#pragma once

#include <vector>

#include "StreamStudio/Core/Error.hpp"

namespace StreamStudio {

class IAudioDeviceEnumerator {
public:
    virtual ~IAudioDeviceEnumerator() = default;

    virtual Result<std::vector<Protocol::AudioDeviceInfo>> Enumerate() const = 0;
};

}
