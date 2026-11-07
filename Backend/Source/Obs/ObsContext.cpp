#include "StreamStudio/Obs/ObsContext.hpp"

namespace StreamStudio {

Result<std::unique_ptr<ObsContext>> ObsContext::Create(std::unique_ptr<IObsGateway> gateway,
                                                       const ObsSettings& settings) {
    if (auto status = gateway->Initialize(settings); !status) {
        return std::unexpected(status.error());
    }
    return std::unique_ptr<ObsContext>(new ObsContext(std::move(gateway)));
}

ObsContext::ObsContext(std::unique_ptr<IObsGateway> gateway) : gateway_(std::move(gateway)) {}

ObsContext::~ObsContext() {
    gateway_->Shutdown();
}

IObsGateway& ObsContext::Gateway() {
    return *gateway_;
}

}
