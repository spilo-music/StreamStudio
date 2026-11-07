#pragma once

#include <filesystem>
#include <fstream>

#include "StreamStudio/Core/ILogSink.hpp"

namespace StreamStudio {

class FileLogSink final : public ILogSink {
public:
    explicit FileLogSink(const std::filesystem::path& filePath);

    bool IsOpen() const;
    void Write(std::string_view line) override;

private:
    std::ofstream stream_;
};

}
