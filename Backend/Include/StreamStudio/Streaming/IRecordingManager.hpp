#pragma once

#include <filesystem>

#include "StreamStudio/Core/Error.hpp"

namespace StreamStudio {

class IRecordingManager {
public:
    virtual ~IRecordingManager() = default;

    virtual Status Start(const std::filesystem::path& path) = 0;
    virtual Status Stop() = 0;
    virtual bool IsRecording() const = 0;
};

}
