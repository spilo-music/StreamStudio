#include "StreamStudio/Streaming/StreamOutputManager.hpp"

namespace StreamStudio {

StreamOutputManager::StreamOutputManager(IObsGateway& gateway, IEventSink& events, Logger& logger,
                                         ReconnectPolicy policy)
    : gateway_(gateway), events_(events), logger_(logger), policy_(policy) {
    gateway_.SetStreamStopHandler([this](const StreamStopEvent& event) { OnStreamStopped(event); });
    gateway_.SetStreamReconnectHandler([this](bool reconnecting) { OnLibraryReconnect(reconnecting); });
    worker_ = std::jthread([this](std::stop_token stopToken) { RunReconnectWorker(stopToken); });
}

StreamOutputManager::~StreamOutputManager() {
    worker_.request_stop();
    wake_.notify_all();
    if (worker_.joinable()) {
        worker_.join();
    }
    gateway_.SetStreamStopHandler(nullptr);
    gateway_.SetStreamReconnectHandler(nullptr);
    if (State() == Protocol::StreamState::Live || State() == Protocol::StreamState::Starting) {
        static_cast<void>(gateway_.StopStream());
    }
}

Status StreamOutputManager::Start(const StreamTarget& target) {
    if (target.url.empty()) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "stream url must not be empty");
    }
    if (target.bitrateKbps < 100 || target.bitrateKbps > 100000) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "bitrate must be between 100 and 100000 kbps");
    }
    {
        std::lock_guard lock(mutex_);
        if (state_ != Protocol::StreamState::Idle && state_ != Protocol::StreamState::Failed) {
            return Fail(Protocol::ErrorCode::InvalidState, "stream is already active");
        }
        target_ = target;
        connectionLost_ = false;
    }
    Transition(Protocol::StreamState::Starting, "start requested");
    if (auto status = gateway_.StartStream(target); !status) {
        Transition(Protocol::StreamState::Failed, status.error().message);
        return status;
    }
    Transition(Protocol::StreamState::Live, "stream started");
    return {};
}

Status StreamOutputManager::Stop() {
    {
        std::lock_guard lock(mutex_);
        if (state_ == Protocol::StreamState::Idle || state_ == Protocol::StreamState::Stopping) {
            return Fail(Protocol::ErrorCode::InvalidState, "stream is not active");
        }
        connectionLost_ = false;
    }
    Transition(Protocol::StreamState::Stopping, "stop requested");
    wake_.notify_all();
    const Status status = gateway_.StopStream();
    Transition(status ? Protocol::StreamState::Idle : Protocol::StreamState::Failed,
               status ? "stream stopped" : status.error().message);
    return status;
}

void StreamOutputManager::SetReconnect(bool enabled, const ReconnectSettings& settings) {
    std::lock_guard lock(mutex_);
    reconnectEnabled_ = enabled;
    policy_ = ReconnectPolicy(settings);
}

Protocol::StreamState StreamOutputManager::State() const {
    std::lock_guard lock(mutex_);
    return state_;
}

std::chrono::seconds StreamOutputManager::LiveDuration() const {
    std::lock_guard lock(mutex_);
    if (!liveSince_ || state_ != Protocol::StreamState::Live) {
        return std::chrono::seconds(0);
    }
    return std::chrono::duration_cast<std::chrono::seconds>(std::chrono::steady_clock::now() - *liveSince_);
}

void StreamOutputManager::OnLibraryReconnect(bool reconnecting) {
    {
        std::lock_guard lock(mutex_);
        if (reconnecting ? state_ != Protocol::StreamState::Live : state_ != Protocol::StreamState::Reconnecting) {
            return;
        }
    }
    Transition(reconnecting ? Protocol::StreamState::Reconnecting : Protocol::StreamState::Live,
               reconnecting ? "connection lost, reconnecting" : "reconnected");
}

void StreamOutputManager::OnStreamStopped(const StreamStopEvent& event) {
    bool reconnect = true;
    {
        std::lock_guard lock(mutex_);
        if (event.requested || state_ != Protocol::StreamState::Live) {
            return;
        }
        reconnect = reconnectEnabled_ && !event.retriesExhausted;
        connectionLost_ = reconnect;
    }
    logger_.Warning("Stream", "connection lost: " + event.reason);
    if (!reconnect) {
        Transition(Protocol::StreamState::Failed, event.reason);
        return;
    }
    Transition(Protocol::StreamState::Reconnecting, event.reason);
    wake_.notify_all();
}

void StreamOutputManager::RunReconnectWorker(std::stop_token stopToken) {
    while (!stopToken.stop_requested()) {
        {
            std::unique_lock lock(mutex_);
            wake_.wait(lock, stopToken, [this] { return connectionLost_; });
            if (stopToken.stop_requested()) {
                return;
            }
            connectionLost_ = false;
        }
        if (!Reconnect(stopToken)) {
            continue;
        }
    }
}

bool StreamOutputManager::Reconnect(std::stop_token stopToken) {
    for (int attempt = 1;; ++attempt) {
        std::optional<std::chrono::milliseconds> delay;
        {
            std::lock_guard lock(mutex_);
            delay = policy_.DelayForAttempt(attempt);
        }
        if (!delay) {
            Transition(Protocol::StreamState::Failed, "reconnect attempts exhausted");
            return false;
        }
        StreamTarget target;
        {
            std::unique_lock lock(mutex_);
            const bool cancelled = wake_.wait_for(lock, stopToken, *delay, [this] {
                return state_ != Protocol::StreamState::Reconnecting;
            });
            if (cancelled || stopToken.stop_requested()) {
                return false;
            }
            target = target_;
        }
        logger_.Info("Stream", "reconnect attempt " + std::to_string(attempt));
        if (gateway_.StartStream(target)) {
            Transition(Protocol::StreamState::Live, "reconnected");
            return true;
        }
    }
}

void StreamOutputManager::Transition(Protocol::StreamState state, const std::string& reason) {
    {
        std::lock_guard lock(mutex_);
        const Protocol::StreamState previous = state_;
        state_ = state;
        if (state == Protocol::StreamState::Live && !(previous == Protocol::StreamState::Reconnecting && liveSince_)) {
            liveSince_ = std::chrono::steady_clock::now();
        }
    }
    events_.Publish(Protocol::EventNames::StreamStateChanged, Protocol::StreamStateChanged{state, reason});
}

}
