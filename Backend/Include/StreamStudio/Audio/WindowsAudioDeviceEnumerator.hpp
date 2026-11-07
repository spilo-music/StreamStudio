#pragma once

#include "StreamStudio/Audio/IAudioDeviceEnumerator.hpp"

namespace StreamStudio {

class WindowsAudioDeviceEnumerator final : public IAudioDeviceEnumerator {
public:
    Result<std::vector<Protocol::AudioDeviceInfo>> Enumerate() const override;
    std::string DefaultName(Protocol::AudioDeviceKind kind) const override;
};

}
