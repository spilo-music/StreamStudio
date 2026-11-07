#include "StreamStudio/Preview/FrameStreamPreviewService.hpp"

#include <cstdlib>
#include <string_view>

namespace StreamStudio {

namespace {

constexpr int MinimumWidth = 64;
constexpr int MaximumWidth = 3840;
constexpr int MaximumFramesPerSecond = 60;

}

FrameStreamPreviewService::FrameStreamPreviewService(IObsGateway& gateway, IFrameSink& sink, Logger& logger,
                                                     unsigned long parentProcessId)
    : gateway_(gateway), sink_(sink), logger_(logger), parentProcessId_(parentProcessId) {}

FrameStreamPreviewService::~FrameStreamPreviewService() {
    Stop();
}

Protocol::PreviewMode FrameStreamPreviewService::Mode() const {
    const char* forced = std::getenv("STREAMSTUDIO_PREVIEW_MODE");
    const bool allowShared = forced == nullptr || std::string_view(forced) != "FrameStream";
    if (allowShared && gateway_.SupportsSharedPreview() && parentProcessId_ != 0) {
        return Protocol::PreviewMode::SharedTexture;
    }
    return Protocol::PreviewMode::FrameStream;
}

bool FrameStreamPreviewService::IsActive() const {
    std::lock_guard lock(mutex_);
    return active_ || sharedActive_;
}

Result<PreviewSize> FrameStreamPreviewService::Start(int width, int framesPerSecond) {
    if (width < MinimumWidth || width > MaximumWidth) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "preview width must be between 64 and 3840");
    }
    if (framesPerSecond < 1 || framesPerSecond > MaximumFramesPerSecond) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "preview fps must be between 1 and 60");
    }
    std::lock_guard lock(mutex_);
    if (active_) {
        gateway_.StopPreviewCapture();
        active_ = false;
    }
    auto size = gateway_.StartPreviewCapture(width, framesPerSecond,
                                             [this](const PreviewFrame& frame) { sink_.Publish(frame); });
    if (!size) {
        return std::unexpected(size.error());
    }
    active_ = true;
    logger_.Info("Preview", "frame stream started at " + std::to_string(size->width) + "x" +
                                std::to_string(size->height));
    return *size;
}

void FrameStreamPreviewService::Stop() {
    std::lock_guard lock(mutex_);
    if (active_) {
        gateway_.StopPreviewCapture();
        active_ = false;
    }
    if (sharedActive_) {
        gateway_.StopSharedPreview();
        sharedActive_ = false;
    }
}

Result<Protocol::PreviewStartSharedResponse> FrameStreamPreviewService::StartShared() {
    if (!gateway_.SupportsSharedPreview() || parentProcessId_ == 0) {
        return Fail(Protocol::ErrorCode::InvalidState, "the shared texture preview is not available");
    }
    std::lock_guard lock(mutex_);
    if (active_) {
        gateway_.StopPreviewCapture();
        active_ = false;
    }
    if (sharedActive_) {
        gateway_.StopSharedPreview();
        sharedActive_ = false;
    }
    auto info = gateway_.StartSharedPreview(parentProcessId_, [this](int index, std::uint64_t sequence) {
        PreviewFrame frame;
        frame.kind = PreviewFrameKind::SharedSignal;
        frame.width = index;
        frame.timestampUs = static_cast<std::int64_t>(sequence);
        sink_.Publish(frame);
    });
    if (!info) {
        return std::unexpected(info.error());
    }
    sharedActive_ = true;
    nlohmann::json handles = nlohmann::json::array();
    for (const std::uint64_t handle : info->handles) {
        handles.push_back(handle);
    }
    logger_.Info("Preview", "shared texture preview started at " + std::to_string(info->width) + "x" +
                                std::to_string(info->height) + " (" + info->pixelFormat + ")");
    return Protocol::PreviewStartSharedResponse{info->width, info->height, info->pixelFormat, std::move(handles)};
}

void FrameStreamPreviewService::StopShared() {
    std::lock_guard lock(mutex_);
    if (!sharedActive_) {
        return;
    }
    gateway_.StopSharedPreview();
    sharedActive_ = false;
}

}
