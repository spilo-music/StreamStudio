#include "StreamStudio/Audio/AudioMixerService.hpp"

#include "StreamStudio/Audio/AudioFilterCatalog.hpp"

#include <algorithm>
#include <cctype>
#include <iterator>

namespace StreamStudio {

namespace {

constexpr const char* DefaultDeviceId = "default";
constexpr int MinimumSyncOffsetMs = 0;
constexpr int MaximumSyncOffsetMs = 2000;

bool MentionsMicrophone(const std::string& name) {
    std::string lowered(name);
    std::transform(lowered.begin(), lowered.end(), lowered.begin(),
                   [](unsigned char character) { return static_cast<char>(std::tolower(character)); });
    return lowered.find("microphone") != std::string::npos || lowered.find("mikrofon") != std::string::npos;
}

bool IsSelectable(const Protocol::AudioDeviceInfo& device) {
    return device.kind == Protocol::AudioDeviceKind::Input || !MentionsMicrophone(device.name);
}

std::string DefaultLabel(const IAudioDeviceEnumerator& devices, Protocol::AudioDeviceKind kind) {
    const std::string name = devices.DefaultName(kind);
    return name.empty() ? "System default" : name + " (system default)";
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

Status AudioMixerService::SetSyncOffset(const std::string& name, int offsetMs) {
    if (offsetMs < MinimumSyncOffsetMs || offsetMs > MaximumSyncOffsetMs) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "sync offset must be between 0 and 2000 ms");
    }
    return gateway_.SetAudioSyncOffset(name, offsetMs);
}

Result<std::vector<Protocol::AudioFilterInfo>> AudioMixerService::ListFilters(const std::string& name) const {
    const auto stored = gateway_.ListAudioFilters(name);
    if (!stored) {
        return std::unexpected(stored.error());
    }
    std::vector<Protocol::AudioFilterInfo> result;
    for (const auto& definition : AudioFilterCatalog::All()) {
        const auto found = std::find_if(stored->begin(), stored->end(),
                                        [&definition](const Protocol::AudioFilterInfo& info) {
                                            return info.kind == definition.kind;
                                        });
        result.push_back(found != stored->end()
                             ? *found
                             : Protocol::AudioFilterInfo{definition.kind, false, AudioFilterCatalog::Defaults(definition)});
    }
    return result;
}

Status AudioMixerService::SetFilter(const std::string& name, const std::string& kind, bool enabled,
                                    const nlohmann::json& values) {
    const AudioFilterDefinition* definition = AudioFilterCatalog::Find(kind);
    if (definition == nullptr) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "unknown filter: " + kind);
    }
    const auto normalized = AudioFilterCatalog::Normalize(*definition, values);
    if (!normalized) {
        return std::unexpected(normalized.error());
    }
    return gateway_.SetAudioFilter(name, kind, enabled, *normalized);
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
    result.push_back(Protocol::AudioDeviceInfo{DefaultDeviceId, DefaultLabel(devices_, Protocol::AudioDeviceKind::Input),
                                               Protocol::AudioDeviceKind::Input, false});
    result.push_back(Protocol::AudioDeviceInfo{DefaultDeviceId, DefaultLabel(devices_, Protocol::AudioDeviceKind::Output),
                                               Protocol::AudioDeviceKind::Output, false});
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
    const bool systemDefault = deviceId == DefaultDeviceId;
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
