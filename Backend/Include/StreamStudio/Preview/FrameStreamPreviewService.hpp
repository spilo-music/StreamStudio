#pragma once

#include <mutex>

#include "StreamStudio/Core/Logger.hpp"
#include "StreamStudio/Preview/IFrameSink.hpp"
#include "StreamStudio/Preview/IPreviewService.hpp"

namespace StreamStudio {

class FrameStreamPreviewService final : public IPreviewService {
public:
    FrameStreamPreviewService(IObsGateway& gateway, IFrameSink& sink, Logger& logger,
                              unsigned long parentProcessId = 0);
    ~FrameStreamPreviewService() override;

    FrameStreamPreviewService(const FrameStreamPreviewService&) = delete;
    FrameStreamPreviewService& operator=(const FrameStreamPreviewService&) = delete;

    Protocol::PreviewMode Mode() const override;
    bool IsActive() const override;
    Result<PreviewSize> Start(int width, int framesPerSecond) override;
    void Stop() override;
    Result<Protocol::PreviewStartSharedResponse> StartShared() override;
    void StopShared() override;

private:
    IObsGateway& gateway_;
    IFrameSink& sink_;
    Logger& logger_;
    mutable std::mutex mutex_;
    bool active_{false};
    bool sharedActive_{false};
    unsigned long parentProcessId_{0};
};

}
