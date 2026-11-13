#pragma once

#include <map>
#include <mutex>
#include <string>

#include "StreamStudio/Obs/IObsGateway.hpp"

namespace StreamStudio {

class SceneAudioProfiles {
public:
    explicit SceneAudioProfiles(IObsGateway& gateway);

    void Created(const std::string& scene);
    void Removed(const std::string& scene);
    void Renamed(const std::string& scene, const std::string& newName);
    void Activated(const std::string& scene);
    void Capture();
    nlohmann::json Export();
    void Restore(const nlohmann::json& profiles, const std::string& activeScene);

private:
    struct ChannelState {
        double volume{1.0};
        bool muted{false};
        bool monitoring{false};
    };
    using Profile = std::map<std::string, ChannelState>;

    Profile Snapshot() const;
    std::string ActiveLocked();

    IObsGateway& gateway_;
    std::mutex mutex_;
    std::map<std::string, Profile> profiles_;
    std::string active_;
};

}
