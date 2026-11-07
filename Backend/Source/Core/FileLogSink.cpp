#include "StreamStudio/Core/FileLogSink.hpp"

namespace StreamStudio {

FileLogSink::FileLogSink(const std::filesystem::path& filePath) {
    std::error_code ignored;
    if (filePath.has_parent_path()) {
        std::filesystem::create_directories(filePath.parent_path(), ignored);
    }
    stream_.open(filePath, std::ios::app);
}

bool FileLogSink::IsOpen() const {
    return stream_.is_open();
}

void FileLogSink::Write(std::string_view line) {
    stream_ << line << '\n';
    stream_.flush();
}

}
