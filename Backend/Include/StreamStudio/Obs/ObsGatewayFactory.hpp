#pragma once

#include <memory>

#include "StreamStudio/Core/Configuration.hpp"
#include "StreamStudio/Core/Logger.hpp"
#include "StreamStudio/Obs/IObsGateway.hpp"

namespace StreamStudio {

class ObsGatewayFactory {
public:
    explicit ObsGatewayFactory(Logger& logger);

    std::unique_ptr<IObsGateway> Create(const ObsSettings& settings) const;

private:
    Logger& logger_;
};

}
