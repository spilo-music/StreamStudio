#include "StreamStudio/Streaming/StreamOutputManager.hpp"

#include <algorithm>
#include <set>

namespace StreamStudio {

namespace {

constexpr std::size_t MaximumIdentifierBytes = 64;

Protocol::DestinationStatus* Find(std::vector<Protocol::DestinationStatus>& list, const std::string& id) {
    const auto found = std::find_if(list.begin(), list.end(),
                                    [&id](const Protocol::DestinationStatus& item) { return item.id == id; });
    return found == list.end() ? nullptr : &*found;
}

}

StreamOutputManager::StreamOutputManager(IObsGateway& gateway, IEventSink& events, Logger& logger,
                                         ReconnectPolicy policy)
    : gateway_(gateway), events_(events), logger_(logger), policy_(policy) {
    gateway_.SetStreamEventHandler([this](const StreamDestinationEvent& event) { OnEvent(event); });
    worker_ = std::jthread([this](std::stop_token stopToken) { RunReconnectWorker(stopToken); });
}

StreamOutputManager::~StreamOutputManager() {
    worker_.request_stop();
    wake_.notify_all();
    if (worker_.joinable()) {
        worker_.join();
    }
    gateway_.SetStreamEventHandler(nullptr);
    const auto current = State();
    if (current == Protocol::StreamState::Live || current == Protocol::StreamState::Starting ||
        current == Protocol::StreamState::Reconnecting) {
        static_cast<void>(gateway_.StopStream());
    }
}

StreamOutputManager::Snapshot StreamOutputManager::RecomputeLocked(const std::string& reason) {
    Protocol::StreamState next = state_;
    if (stopping_) {
        next = Protocol::StreamState::Stopping;
    } else if (!destinations_.empty()) {
        const auto has = [this](Protocol::DestinationState wanted) {
            return std::any_of(destinations_.begin(), destinations_.end(),
                               [wanted](const Protocol::DestinationStatus& item) { return item.state == wanted; });
        };
        if (has(Protocol::DestinationState::Live)) {
            next = Protocol::StreamState::Live;
        } else if (has(Protocol::DestinationState::Reconnecting)) {
            next = Protocol::StreamState::Reconnecting;
        } else if (has(Protocol::DestinationState::Starting)) {
            next = Protocol::StreamState::Starting;
        } else if (has(Protocol::DestinationState::Failed)) {
            next = Protocol::StreamState::Failed;
        } else {
            next = Protocol::StreamState::Idle;
        }
    }
    Snapshot snapshot;
    snapshot.destinations = destinations_;
    if (next != state_) {
        if (next == Protocol::StreamState::Live &&
            (!liveSince_ || state_ == Protocol::StreamState::Starting || state_ == Protocol::StreamState::Idle ||
             state_ == Protocol::StreamState::Failed)) {
            liveSince_ = std::chrono::steady_clock::now();
        }
        state_ = next;
        snapshot.changed = next;
        snapshot.reason = reason;
    }
    return snapshot;
}

void StreamOutputManager::Publish(const Snapshot& snapshot) {
    if (snapshot.changed) {
        events_.Publish(Protocol::EventNames::StreamStateChanged,
                        Protocol::StreamStateChanged{*snapshot.changed, snapshot.reason});
    }
    events_.Publish(Protocol::EventNames::StreamDestinationsChanged,
                    Protocol::DestinationsChanged{snapshot.destinations});
}

Status StreamOutputManager::Start(const StreamTarget& requested) {
    StreamTarget target = requested;
    if (target.destinations.empty()) {
        if (target.url.empty()) {
            return Fail(Protocol::ErrorCode::InvalidPayload, "stream url must not be empty");
        }
        target.destinations.push_back(StreamDestinationTarget{"default", target.protocol, target.url, target.key});
    }
    if (target.destinations.size() > MaximumDestinations) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "at most 8 destinations can be streamed to at once");
    }
    std::set<std::string> identifiers;
    for (const auto& destination : target.destinations) {
        if (destination.id.empty() || destination.id.size() > MaximumIdentifierBytes ||
            !identifiers.insert(destination.id).second) {
            return Fail(Protocol::ErrorCode::InvalidPayload, "destination identifiers must be unique and not empty");
        }
        if (destination.url.empty()) {
            return Fail(Protocol::ErrorCode::InvalidPayload, "stream url must not be empty");
        }
    }
    if (target.bitrateKbps < 100 || target.bitrateKbps > 100000) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "bitrate must be between 100 and 100000 kbps");
    }
    Snapshot starting;
    {
        std::lock_guard lock(mutex_);
        if (state_ != Protocol::StreamState::Idle && state_ != Protocol::StreamState::Failed) {
            return Fail(Protocol::ErrorCode::InvalidState, "stream is already active");
        }
        target_ = target;
        connectionLost_ = false;
        stopping_ = false;
        liveSince_.reset();
        destinations_.clear();
        for (const auto& destination : target.destinations) {
            destinations_.push_back(Protocol::DestinationStatus{destination.id, Protocol::DestinationState::Starting, ""});
        }
        state_ = Protocol::StreamState::Idle;
        starting = RecomputeLocked("start requested");
        Publish(starting);
    }
    if (auto status = gateway_.StartStream(target); !status) {
        Snapshot failed;
        {
            std::lock_guard lock(mutex_);
            for (auto& item : destinations_) {
                item.state = Protocol::DestinationState::Failed;
                item.reason = status.error().message;
            }
            failed = RecomputeLocked(status.error().message);
            Publish(failed);
        }
        return status;
    }
    return {};
}

Status StreamOutputManager::Stop() {
    Snapshot stopping;
    {
        std::lock_guard lock(mutex_);
        if (state_ == Protocol::StreamState::Idle || state_ == Protocol::StreamState::Stopping) {
            return Fail(Protocol::ErrorCode::InvalidState, "stream is not active");
        }
        connectionLost_ = false;
        stopping_ = true;
        stopping = RecomputeLocked("stop requested");
        Publish(stopping);
    }
    wake_.notify_all();
    const Status status = gateway_.StopStream();
    Snapshot stopped;
    {
        std::lock_guard lock(mutex_);
        stopping_ = false;
        for (auto& item : destinations_) {
            item.state = status ? Protocol::DestinationState::Stopped : Protocol::DestinationState::Failed;
            item.reason = status ? std::string() : status.error().message;
        }
        stopped = RecomputeLocked(status ? "stream stopped" : status.error().message);
        Publish(stopped);
    }
    return status;
}

Protocol::StreamState StreamOutputManager::State() const {
    std::lock_guard lock(mutex_);
    return state_;
}

std::vector<Protocol::DestinationStatus> StreamOutputManager::Destinations() const {
    std::lock_guard lock(mutex_);
    return destinations_;
}

void StreamOutputManager::SetReconnect(bool enabled, const ReconnectSettings& settings) {
    std::lock_guard lock(mutex_);
    reconnectEnabled_ = enabled;
    policy_ = ReconnectPolicy(settings);
}

std::chrono::seconds StreamOutputManager::LiveDuration() const {
    std::lock_guard lock(mutex_);
    if (!liveSince_ || state_ != Protocol::StreamState::Live) {
        return std::chrono::seconds(0);
    }
    return std::chrono::duration_cast<std::chrono::seconds>(std::chrono::steady_clock::now() - *liveSince_);
}

void StreamOutputManager::OnEvent(const StreamDestinationEvent& event) {
    Snapshot snapshot;
    bool wakeWorker = false;
    {
        std::lock_guard lock(mutex_);
        auto* item = Find(destinations_, event.destination);
        if (item == nullptr || state_ == Protocol::StreamState::Idle) {
            return;
        }
        std::string reason;
        switch (event.kind) {
            case StreamEventKind::Started:
                item->state = Protocol::DestinationState::Live;
                item->reason.clear();
                break;
            case StreamEventKind::Reconnecting:
                item->state = Protocol::DestinationState::Reconnecting;
                reason = "connection lost, reconnecting";
                break;
            case StreamEventKind::Reconnected:
                item->state = Protocol::DestinationState::Live;
                item->reason.clear();
                reason = "reconnected";
                break;
            case StreamEventKind::Stopped:
                if (event.requested || stopping_) {
                    item->state = Protocol::DestinationState::Stopped;
                    item->reason.clear();
                } else if (!event.retriesExhausted && reconnectEnabled_ && destinations_.size() == 1) {
                    item->state = Protocol::DestinationState::Reconnecting;
                    item->reason = event.reason;
                    connectionLost_ = true;
                    wakeWorker = true;
                    reason = event.reason;
                } else {
                    item->state = Protocol::DestinationState::Failed;
                    item->reason = event.reason;
                    reason = event.reason;
                }
                break;
        }
        if (event.kind == StreamEventKind::Stopped && !event.requested && !stopping_) {
            logger_.Warning("Stream", "destination " + event.destination + " lost: " + event.reason);
        }
        snapshot = RecomputeLocked(reason);
        Publish(snapshot);
    }
    if (wakeWorker) {
        wake_.notify_all();
    }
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
        Reconnect(stopToken);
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
            Snapshot failed;
            {
                std::lock_guard lock(mutex_);
                for (auto& item : destinations_) {
                    item.state = Protocol::DestinationState::Failed;
                    item.reason = "reconnect attempts exhausted";
                }
                failed = RecomputeLocked("reconnect attempts exhausted");
                Publish(failed);
            }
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
            Snapshot recovered;
            {
                std::lock_guard lock(mutex_);
                for (auto& item : destinations_) {
                    if (item.state == Protocol::DestinationState::Reconnecting) {
                        item.state = Protocol::DestinationState::Live;
                        item.reason.clear();
                    }
                }
                recovered = RecomputeLocked("reconnected");
                Publish(recovered);
            }
            return true;
        }
    }
}

}
