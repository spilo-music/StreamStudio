#pragma once

#include "StreamStudio/Core/Error.hpp"
#include "StreamStudio/Obs/IObsGateway.hpp"

namespace StreamStudio {

class IPreviewService {
public:
    virtual ~IPreviewService() = default;

    virtual Protocol::PreviewMode Mode() const = 0;
    virtual bool IsActive() const = 0;
    virtual Result<PreviewSize> Start(int width, int framesPerSecond) = 0;
    virtual void Stop() = 0;
    virtual Result<Protocol::PreviewStartSharedResponse> StartShared() = 0;
    virtual void StopShared() = 0;
};

}
