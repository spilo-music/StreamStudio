#include "StreamStudio/Audio/AudioMixerService.hpp"

#include <algorithm>
#include <iterator>

namespace StreamStudio {

namespace {

constexpr const char* DefaultDeviceId = "default";

bool IsSelectable(const Protocol::AudioDeviceInfo& device) {
    return device.kind == Protocol::AudioDeviceKind::Input || device.isMonitor;
}

}

AudioMixerService::AudioMixerService(IObsGateway& gateway, const IAudioDeviceEnumerator& devices,
                                     SceneAudioProfiles* profiles)
    : gateway_(gateway), devices_(devices), profiles_(profiles) {}

std::vector<Protocol::AudioChannelInfo> AudioMixerService::List() const {
    return gateway_.ListAudioChannels();
}

Status AudioMixerService::SetVolume(const std::string& name, double volume) {
    if (!(volume >= 0.0 && volume <= 1.0)) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "volume must be between 0 and 1");
    }
    auto status = gateway_.SetAudioVolume(name, volume);
    if (status && profiles_ != nullptr) {
        profiles_->Capture();
    }
    return status;
}

Status AudioMixerService::SetMuted(const std::string& name, bool muted) {
    auto status = gateway_.SetAudioMuted(name, muted);
    if (status && profiles_ != nullptr) {
        profiles_->Capture();
    }
    return status;
}

Status AudioMixerService::SetMonitoring(const std::string& name, bool enabled) {
    auto status = gateway_.SetAudioMonitoring(name, enabled);
    if (status && profiles_ != nullptr) {
        profiles_->Capture();
    }
    return status;
}

std::vector<Protocol::AudioLevel> AudioMixerService::Levels() const {
    return gateway_.ReadAudioLevels();
}

Result<std::vector<Protocol::AudioDeviceInfo>> AudioMixerService::ListDevices() const {
    auto enumerated = devices_.Enumerate();
    if (!enumerated) {
        return std::unexpected(enumerated.error());
    }
    std::vector<Protocol::AudioDeviceInfo> result;
    result.push_back(
        Protocol::AudioDeviceInfo{DefaultDeviceId, "Default", Protocol::AudioDeviceKind::Input, false});
    std::copy_if(enumerated->begin(), enumerated->end(), std::back_inserter(result), IsSelectable);
    return result;
}

Status AudioMixerService::SetDevice(const std::string& name, const std::string& deviceId) {
    const auto channels = gateway_.ListAudioChannels();
    const auto channel = std::find_if(channels.begin(), channels.end(),
                                      [&name](const Protocol::AudioChannelInfo& candidate) {
                                          return candidate.name == name;
                                      });
    if (channel == channels.end()) {
        return Fail(Protocol::ErrorCode::NotFound, "audio channel not found: " + name);
    }
    const bool systemDefault = deviceId == DefaultDeviceId && channel->kind == Protocol::AudioDeviceKind::Input;
    if (!systemDefault) {
        const auto available = devices_.Enumerate();
        if (!available) {
            return std::unexpected(available.error());
        }
        const bool known = std::any_of(available->begin(), available->end(),
                                       [&](const Protocol::AudioDeviceInfo& device) {
                                           return device.id == deviceId && device.kind == channel->kind &&
                                                  IsSelectable(device);
                                       });
        if (!known) {
            return Fail(Protocol::ErrorCode::InvalidPayload, "unknown audio device for this channel");
        }
    }
    return gateway_.SetAudioDevice(name, deviceId);
}

}
