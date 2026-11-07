#pragma once

#include "StreamStudio/Obs/IObsGateway.hpp"
#include "StreamStudio/Streaming/IStreamOutputManager.hpp"

namespace StreamStudio {

class OutputSettingsService {
public:
    OutputSettingsService(IObsGateway& gateway, IStreamOutputManager& stream);

    Status ConfigureOutput(const Protocol::OutputConfigureRequest& request);
    Result<Protocol::VideoConfigureResponse> ConfigureVideo(const Protocol::VideoConfigureRequest& request);

private:
    IObsGateway& gateway_;
    IStreamOutputManager& stream_;
};

}
