#pragma once

#include "StreamStudio/Audio/IAudioDeviceEnumerator.hpp"
#include "StreamStudio/Audio/IAudioMixerService.hpp"
#include "StreamStudio/Audio/SceneAudioProfiles.hpp"
#include "StreamStudio/Obs/IObsGateway.hpp"

namespace StreamStudio {

class AudioMixerService final : public IAudioMixerService {
public:
    AudioMixerService(IObsGateway& gateway, const IAudioDeviceEnumerator& devices,
                      SceneAudioProfiles* profiles = nullptr);

    std::vector<Protocol::AudioChannelInfo> List() const override;
    Status SetVolume(const std::string& name, double volume) override;
    Status SetMuted(const std::string& name, bool muted) override;
    Status SetMonitoring(const std::string& name, bool enabled) override;
    Status SetSyncOffset(const std::string& name, int offsetMs) override;
    Result<std::vector<Protocol::AudioFilterInfo>> ListFilters(const std::string& name) const override;
    Status SetFilter(const std::string& name, const std::string& kind, bool enabled,
                     const nlohmann::json& values) override;
    std::vector<Protocol::AudioLevel> Levels() const override;
    Result<std::vector<Protocol::AudioDeviceInfo>> ListDevices() const override;
    Status SetDevice(const std::string& name, const std::string& deviceId) override;

private:
    IObsGateway& gateway_;
    const IAudioDeviceEnumerator& devices_;
    SceneAudioProfiles* profiles_;
};

}
