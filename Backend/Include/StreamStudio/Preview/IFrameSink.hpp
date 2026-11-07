#pragma once

#include "StreamStudio/Obs/IObsGateway.hpp"

namespace StreamStudio {

class IFrameSink {
public:
    virtual ~IFrameSink() = default;

    virtual void Publish(const PreviewFrame& frame) = 0;
};

}
