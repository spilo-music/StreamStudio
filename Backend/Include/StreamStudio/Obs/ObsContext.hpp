#pragma once

#include <memory>

#include "StreamStudio/Obs/IObsGateway.hpp"

namespace StreamStudio {

class ObsContext {
public:
    static Result<std::unique_ptr<ObsContext>> Create(std::unique_ptr<IObsGateway> gateway,
                                                      const ObsSettings& settings);
    ~ObsContext();

    ObsContext(const ObsContext&) = delete;
    ObsContext& operator=(const ObsContext&) = delete;

    IObsGateway& Gateway();

private:
    explicit ObsContext(std::unique_ptr<IObsGateway> gateway);

    std::unique_ptr<IObsGateway> gateway_;
};

}
