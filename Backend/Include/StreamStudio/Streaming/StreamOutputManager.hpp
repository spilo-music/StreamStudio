#pragma once

#include <condition_variable>
#include <mutex>
#include <optional>
#include <string>
#include <thread>

#include "StreamStudio/Core/IEventSink.hpp"
#include "StreamStudio/Core/Logger.hpp"
#include "StreamStudio/Streaming/IStreamOutputManager.hpp"
#include "StreamStudio/Streaming/ReconnectPolicy.hpp"

namespace StreamStudio {

class StreamOutputManager final : public IStreamOutputManager {
public:
    StreamOutputManager(IObsGateway& gateway, IEventSink& events, Logger& logger, ReconnectPolicy policy);
    ~StreamOutputManager() override;

    StreamOutputManager(const StreamOutputManager&) = delete;
    StreamOutputManager& operator=(const StreamOutputManager&) = delete;

    Status Start(const StreamTarget& target) override;
    Status Stop() override;
    Protocol::StreamState State() const override;
    std::chrono::seconds LiveDuration() const override;
    void SetReconnect(bool enabled, const ReconnectSettings& settings) override;

private:
    void OnStreamStopped(const StreamStopEvent& event);
    void OnLibraryReconnect(bool reconnecting);
    void RunReconnectWorker(std::stop_token stopToken);
    bool Reconnect(std::stop_token stopToken);
    void Transition(Protocol::StreamState state, const std::string& reason);

    IObsGateway& gateway_;
    IEventSink& events_;
    Logger& logger_;
    ReconnectPolicy policy_;
    bool reconnectEnabled_{true};

    mutable std::mutex mutex_;
    std::condition_variable_any wake_;
    Protocol::StreamState state_{Protocol::StreamState::Idle};
    StreamTarget target_;
    bool connectionLost_{false};
    std::optional<std::chrono::steady_clock::time_point> liveSince_;
    std::jthread worker_;
};

}
