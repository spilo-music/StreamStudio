#pragma once

#include <condition_variable>
#include <mutex>
#include <optional>
#include <string>
#include <thread>
#include <vector>

#include "StreamStudio/Core/IEventSink.hpp"
#include "StreamStudio/Core/Logger.hpp"
#include "StreamStudio/Streaming/IStreamOutputManager.hpp"
#include "StreamStudio/Streaming/ReconnectPolicy.hpp"

namespace StreamStudio {

class StreamOutputManager final : public IStreamOutputManager {
public:
    static constexpr std::size_t MaximumDestinations = 8;

    StreamOutputManager(IObsGateway& gateway, IEventSink& events, Logger& logger, ReconnectPolicy policy);
    ~StreamOutputManager() override;

    StreamOutputManager(const StreamOutputManager&) = delete;
    StreamOutputManager& operator=(const StreamOutputManager&) = delete;

    Status Start(const StreamTarget& target) override;
    Status Stop() override;
    Protocol::StreamState State() const override;
    std::chrono::seconds LiveDuration() const override;
    std::vector<Protocol::DestinationStatus> Destinations() const override;
    void SetReconnect(bool enabled, const ReconnectSettings& settings) override;

private:
    struct Snapshot {
        std::optional<Protocol::StreamState> changed;
        std::string reason;
        std::vector<Protocol::DestinationStatus> destinations;
    };

    void OnEvent(const StreamDestinationEvent& event);
    void RunReconnectWorker(std::stop_token stopToken);
    bool Reconnect(std::stop_token stopToken);
    Snapshot RecomputeLocked(const std::string& reason);
    void Publish(const Snapshot& snapshot);

    IObsGateway& gateway_;
    IEventSink& events_;
    Logger& logger_;
    ReconnectPolicy policy_;

    mutable std::mutex mutex_;
    std::condition_variable_any wake_;
    Protocol::StreamState state_{Protocol::StreamState::Idle};
    StreamTarget target_;
    std::vector<Protocol::DestinationStatus> destinations_;
    bool reconnectEnabled_{true};
    bool stopping_{false};
    bool connectionLost_{false};
    std::optional<std::chrono::steady_clock::time_point> liveSince_;
    std::jthread worker_;
};

}
