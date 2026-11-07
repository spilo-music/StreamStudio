#pragma once

#include <chrono>
#include <mutex>

#include "StreamStudio/Obs/IObsGateway.hpp"
#include "StreamStudio/Streaming/IRecordingManager.hpp"
#include "StreamStudio/Streaming/IStreamOutputManager.hpp"
#include "StreamStudio/Utilities/ISystemStatsSampler.hpp"

namespace StreamStudio {

class StatsCollector {
public:
    StatsCollector(IObsGateway& gateway, IStreamOutputManager& stream, IRecordingManager& recording,
                   ISystemStatsSampler& sampler);

    Protocol::StatsSnapshot Collect();

private:
    IObsGateway& gateway_;
    IStreamOutputManager& stream_;
    IRecordingManager& recording_;
    ISystemStatsSampler& sampler_;

    std::mutex mutex_;
    std::uint64_t previousBytes_{0};
    std::chrono::steady_clock::time_point previousTime_{std::chrono::steady_clock::now()};
};

}
