#include "StreamStudio/Streaming/OutputSettingsService.hpp"

#include <algorithm>
#include <array>
#include <string_view>

namespace StreamStudio {

namespace {

constexpr std::array<std::string_view, 5> RecordingFormats = {"mkv", "mp4", "mov", "flv", "ts"};

bool InRange(std::int64_t value, std::int64_t low, std::int64_t high) {
    return value >= low && value <= high;
}

bool ValidSize(std::int64_t width, std::int64_t height) {
    return InRange(width, 320, 7680) && InRange(height, 180, 4320) && width % 2 == 0 && height % 2 == 0;
}

}

OutputSettingsService::OutputSettingsService(IObsGateway& gateway, IStreamOutputManager& stream)
    : gateway_(gateway), stream_(stream) {}

Status OutputSettingsService::ConfigureOutput(const Protocol::OutputConfigureRequest& request) {
    if (!InRange(request.audioBitrateKbps, 32, 512)) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "audio bitrate must be between 32 and 512 kbps");
    }
    if (!InRange(request.keyframeSeconds, 0, 10)) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "keyframe interval must be between 0 and 10 seconds");
    }
    if (std::find(RecordingFormats.begin(), RecordingFormats.end(), request.recordingFormat) ==
        RecordingFormats.end()) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "unsupported recording format: " + request.recordingFormat);
    }
    if (!InRange(request.recordingBitrateKbps, 500, 200000)) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "recording bitrate must be between 500 and 200000 kbps");
    }
    if (!InRange(request.recordingQp, 0, 51)) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "recording quality must be between 0 and 51");
    }
    if (!InRange(request.reconnectDelaySeconds, 1, 600) || !InRange(request.reconnectMaxAttempts, 1, 1000)) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "reconnect settings are out of range");
    }
    OutputConfiguration configuration;
    configuration.encoder = request.encoder;
    configuration.audioBitrateKbps = static_cast<int>(request.audioBitrateKbps);
    configuration.keyframeSeconds = static_cast<int>(request.keyframeSeconds);
    configuration.recordingFormat = request.recordingFormat;
    configuration.recordingBitrateKbps = static_cast<int>(request.recordingBitrateKbps);
    configuration.recordingQp = static_cast<int>(request.recordingQp);
    configuration.reconnectEnabled = request.reconnectEnabled;
    configuration.reconnectDelaySeconds = static_cast<int>(request.reconnectDelaySeconds);
    configuration.reconnectMaxAttempts = static_cast<int>(request.reconnectMaxAttempts);
    if (auto status = gateway_.ConfigureOutput(configuration); !status) {
        return status;
    }
    ReconnectSettings reconnect;
    reconnect.maxAttempts = static_cast<int>(request.reconnectMaxAttempts);
    reconnect.initialDelay = std::chrono::seconds(request.reconnectDelaySeconds);
    reconnect.maxDelay = std::chrono::seconds(request.reconnectDelaySeconds);
    stream_.SetReconnect(request.reconnectEnabled, reconnect);
    return {};
}

Result<Protocol::VideoConfigureResponse> OutputSettingsService::ConfigureVideo(
    const Protocol::VideoConfigureRequest& request) {
    if (!ValidSize(request.baseWidth, request.baseHeight) || !ValidSize(request.outputWidth, request.outputHeight)) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "resolutions must be even and between 320x180 and 7680x4320");
    }
    if (!InRange(request.fps, 1, 240)) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "frame rate must be between 1 and 240");
    }
    VideoConfiguration configuration;
    configuration.baseWidth = static_cast<int>(request.baseWidth);
    configuration.baseHeight = static_cast<int>(request.baseHeight);
    configuration.outputWidth = static_cast<int>(request.outputWidth);
    configuration.outputHeight = static_cast<int>(request.outputHeight);
    configuration.fps = static_cast<int>(request.fps);
    configuration.downscaleFilter = request.downscaleFilter;
    return gateway_.ConfigureVideo(configuration);
}

}
