#pragma once

#include <chrono>
#include <vector>

#include "StreamStudio/Core/Configuration.hpp"
#include "StreamStudio/Core/Error.hpp"
#include "StreamStudio/Obs/IObsGateway.hpp"

namespace StreamStudio {

class IStreamOutputManager {
public:
    virtual ~IStreamOutputManager() = default;

    virtual Status Start(const StreamTarget& target) = 0;
    virtual Status Stop() = 0;
    virtual Protocol::StreamState State() const = 0;
    virtual std::chrono::seconds LiveDuration() const = 0;
    virtual std::vector<Protocol::DestinationStatus> Destinations() const = 0;
    virtual void SetReconnect(bool enabled, const ReconnectSettings& settings) = 0;
};

}
