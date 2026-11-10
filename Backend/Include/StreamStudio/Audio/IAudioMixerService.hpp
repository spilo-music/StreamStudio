#pragma once

#include <string>
#include <vector>

#include "StreamStudio/Core/Error.hpp"

namespace StreamStudio {

class IAudioMixerService {
public:
    virtual ~IAudioMixerService() = default;

    virtual std::vector<Protocol::AudioChannelInfo> List() const = 0;
    virtual Status SetVolume(const std::string& name, double volume) = 0;
    virtual Status SetMuted(const std::string& name, bool muted) = 0;
    virtual Status SetMonitoring(const std::string& name, bool enabled) = 0;
    virtual Status SetSyncOffset(const std::string& name, int offsetMs) = 0;
    virtual Result<std::vector<Protocol::AudioFilterInfo>> ListFilters(const std::string& name) const = 0;
    virtual Status SetFilter(const std::string& name, const std::string& kind, bool enabled,
                             const nlohmann::json& values) = 0;
    virtual std::vector<Protocol::AudioLevel> Levels() const = 0;
    virtual Result<std::vector<Protocol::AudioDeviceInfo>> ListDevices() const = 0;
    virtual Status SetDevice(const std::string& name, const std::string& deviceId) = 0;
};

}
