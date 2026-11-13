#include "StreamStudio/Audio/SceneAudioProfiles.hpp"

namespace StreamStudio {

SceneAudioProfiles::SceneAudioProfiles(IObsGateway& gateway) : gateway_(gateway) {
    std::lock_guard lock(mutex_);
    ActiveLocked();
}

SceneAudioProfiles::Profile SceneAudioProfiles::Snapshot() const {
    Profile profile;
    for (const auto& channel : gateway_.ListAudioChannels()) {
        profile[channel.name] = ChannelState{channel.volume, channel.muted, channel.monitoring};
    }
    return profile;
}

std::string SceneAudioProfiles::ActiveLocked() {
    if (active_.empty()) {
        for (const auto& scene : gateway_.ListScenes()) {
            if (scene.isActive) {
                active_ = scene.name;
                break;
            }
        }
    }
    return active_;
}

void SceneAudioProfiles::Created(const std::string& scene) {
    std::lock_guard lock(mutex_);
    if (profiles_.contains(scene)) {
        return;
    }
    const std::string active = ActiveLocked();
    const auto source = profiles_.find(active);
    profiles_[scene] = source != profiles_.end() ? source->second : Snapshot();
}

void SceneAudioProfiles::Removed(const std::string& scene) {
    std::lock_guard lock(mutex_);
    profiles_.erase(scene);
}

void SceneAudioProfiles::Renamed(const std::string& scene, const std::string& newName) {
    std::lock_guard lock(mutex_);
    if (auto node = profiles_.extract(scene); !node.empty()) {
        node.key() = newName;
        profiles_.insert(std::move(node));
    }
    if (active_ == scene) {
        active_ = newName;
    }
}

void SceneAudioProfiles::Activated(const std::string& scene) {
    std::lock_guard lock(mutex_);
    const std::string previous = ActiveLocked();
    if (!previous.empty() && previous != scene) {
        profiles_[previous] = Snapshot();
    }
    auto found = profiles_.find(scene);
    if (found == profiles_.end()) {
        found = profiles_.emplace(scene, Snapshot()).first;
    }
    for (const auto& [name, state] : found->second) {
        static_cast<void>(gateway_.SetAudioVolume(name, state.volume));
        static_cast<void>(gateway_.SetAudioMuted(name, state.muted));
        static_cast<void>(gateway_.SetAudioMonitoring(name, state.monitoring));
    }
    active_ = scene;
}

nlohmann::json SceneAudioProfiles::Export() {
    std::lock_guard lock(mutex_);
    const std::string active = ActiveLocked();
    if (!active.empty()) {
        profiles_[active] = Snapshot();
    }
    nlohmann::json result = nlohmann::json::object();
    for (const auto& [scene, profile] : profiles_) {
        nlohmann::json channels = nlohmann::json::object();
        for (const auto& [name, state] : profile) {
            channels[name] = {{"volume", state.volume}, {"muted", state.muted}, {"monitoring", state.monitoring}};
        }
        result[scene] = std::move(channels);
    }
    return result;
}

void SceneAudioProfiles::Restore(const nlohmann::json& profiles, const std::string& activeScene) {
    std::lock_guard lock(mutex_);
    profiles_.clear();
    if (profiles.is_object()) {
        for (const auto& [scene, channels] : profiles.items()) {
            if (!channels.is_object()) {
                continue;
            }
            Profile profile;
            for (const auto& [name, state] : channels.items()) {
                if (!state.is_object() || !state.value("volume", nlohmann::json()).is_number() ||
                    !state.value("muted", nlohmann::json(false)).is_boolean() ||
                    !state.value("monitoring", nlohmann::json(false)).is_boolean()) {
                    continue;
                }
                const double volume = state["volume"].get<double>();
                profile[name] = ChannelState{volume < 0.0 ? 0.0 : (volume > 1.0 ? 1.0 : volume),
                                             state.value("muted", false), state.value("monitoring", false)};
            }
            profiles_[scene] = std::move(profile);
        }
    }
    active_ = activeScene;
    const auto found = profiles_.find(activeScene);
    if (found == profiles_.end()) {
        profiles_[activeScene] = Snapshot();
        return;
    }
    for (const auto& [name, state] : found->second) {
        static_cast<void>(gateway_.SetAudioVolume(name, state.volume));
        static_cast<void>(gateway_.SetAudioMuted(name, state.muted));
        static_cast<void>(gateway_.SetAudioMonitoring(name, state.monitoring));
    }
}

void SceneAudioProfiles::Capture() {
    std::lock_guard lock(mutex_);
    const std::string active = ActiveLocked();
    if (!active.empty()) {
        profiles_[active] = Snapshot();
    }
}

}
