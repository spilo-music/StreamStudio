#include "StreamStudio/Streaming/RecordingManager.hpp"

#include <windows.h>
#include <shlobj.h>

namespace StreamStudio {

namespace {

std::filesystem::path VideosDirectory() {
    PWSTR raw = nullptr;
    std::filesystem::path result;
    if (SUCCEEDED(SHGetKnownFolderPath(FOLDERID_Videos, 0, nullptr, &raw)) && raw != nullptr) {
        result = raw;
    }
    CoTaskMemFree(raw);
    return result;
}

}

RecordingManager::RecordingManager(IObsGateway& gateway) : gateway_(gateway) {}

RecordingManager::~RecordingManager() {
    if (recording_.exchange(false)) {
        static_cast<void>(gateway_.StopRecording());
    }
}

Status RecordingManager::Start(const std::filesystem::path& requested) {
    std::filesystem::path path = requested;
    if (path.is_relative() && !path.empty()) {
        const auto videos = VideosDirectory();
        if (!videos.empty()) {
            path = videos / path;
        }
    }
    if (path.empty() || !path.has_filename()) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "recording path must name a file");
    }
    if (recording_.load()) {
        return Fail(Protocol::ErrorCode::InvalidState, "recording is already active");
    }
    std::error_code directoryError;
    if (path.has_parent_path()) {
        std::filesystem::create_directories(path.parent_path(), directoryError);
        if (directoryError) {
            return Fail(Protocol::ErrorCode::InvalidPayload,
                        "recording directory unavailable: " + directoryError.message());
        }
    }
    if (auto status = gateway_.StartRecording(path); !status) {
        return status;
    }
    recording_.store(true);
    return {};
}

Status RecordingManager::Stop() {
    if (!recording_.exchange(false)) {
        return Fail(Protocol::ErrorCode::InvalidState, "recording is not active");
    }
    return gateway_.StopRecording();
}

bool RecordingManager::IsRecording() const {
    return recording_.load();
}

}
