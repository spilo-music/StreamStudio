#pragma once

#include <chrono>
#include <condition_variable>
#include <mutex>
#include <string_view>
#include <thread>

#include "StreamStudio/Audio/SceneAudioProfiles.hpp"
#include "StreamStudio/Core/Logger.hpp"
#include "StreamStudio/Obs/IObsGateway.hpp"
#include "StreamStudio/Storage/ICollectionStorage.hpp"

namespace StreamStudio {

class SceneCollectionService {
public:
    SceneCollectionService(IObsGateway& gateway, SceneAudioProfiles& profiles, ICollectionStorage& storage,
                           Logger& logger, std::chrono::milliseconds debounce = std::chrono::milliseconds(1000));
    ~SceneCollectionService();

    SceneCollectionService(const SceneCollectionService&) = delete;
    SceneCollectionService& operator=(const SceneCollectionService&) = delete;

    Status Restore();
    Status SaveNow();
    void Observe(std::string_view command);
    void Stop();

    static nlohmann::json Validate(const nlohmann::json& document);

private:
    nlohmann::json Snapshot() const;
    Status Apply(const nlohmann::json& document);
    void Run(std::stop_token stopToken);

    IObsGateway& gateway_;
    SceneAudioProfiles& profiles_;
    ICollectionStorage& storage_;
    Logger& logger_;
    std::chrono::milliseconds debounce_;

    std::mutex mutex_;
    std::condition_variable_any wake_;
    bool dirty_{false};
    std::chrono::steady_clock::time_point lastChange_;
    std::mutex saveMutex_;
    std::jthread worker_;
};

}
