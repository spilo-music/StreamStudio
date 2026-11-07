#include "StreamStudio/Preview/FrameStreamPreviewService.hpp"

namespace StreamStudio {

namespace {

constexpr int MinimumWidth = 64;
constexpr int MaximumWidth = 3840;
constexpr int MaximumFramesPerSecond = 60;

}

FrameStreamPreviewService::FrameStreamPreviewService(IObsGateway& gateway, IFrameSink& sink, Logger& logger)
    : gateway_(gateway), sink_(sink), logger_(logger) {}

FrameStreamPreviewService::~FrameStreamPreviewService() {
    Stop();
}

Protocol::PreviewMode FrameStreamPreviewService::Mode() const {
    return Protocol::PreviewMode::FrameStream;
}

bool FrameStreamPreviewService::IsActive() const {
    std::lock_guard lock(mutex_);
    return active_;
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
    if (!active_) {
        return;
    }
    gateway_.StopPreviewCapture();
    active_ = false;
}

}
