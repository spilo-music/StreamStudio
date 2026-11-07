#include "StreamStudio/Obs/ObsGatewayFactory.hpp"

#include "StreamStudio/Obs/SimulatedObsGateway.hpp"

#ifdef STREAMSTUDIO_WITH_LIBOBS
#include "StreamStudio/Obs/LibObsGateway.hpp"
#endif

namespace StreamStudio {

ObsGatewayFactory::ObsGatewayFactory(Logger& logger) : logger_(logger) {}

std::unique_ptr<IObsGateway> ObsGatewayFactory::Create([[maybe_unused]] const ObsSettings& settings) const {
#ifdef STREAMSTUDIO_WITH_LIBOBS
    if (!settings.useSimulatedGateway) {
        logger_.Info("Obs", "using libobs gateway");
        return std::make_unique<LibObsGateway>();
    }
#endif
    logger_.Warning("Obs", "using simulated gateway; no real video or streaming output is produced");
    return std::make_unique<SimulatedObsGateway>();
}

}
