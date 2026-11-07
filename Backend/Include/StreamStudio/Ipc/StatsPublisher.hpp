#pragma once

#include <chrono>
#include <condition_variable>
#include <mutex>
#include <thread>

#include "StreamStudio/Core/IEventSink.hpp"
#include "StreamStudio/Streaming/StatsCollector.hpp"

namespace StreamStudio {

class StatsPublisher {
public:
    StatsPublisher(StatsCollector& collector, IEventSink& events, std::chrono::milliseconds interval);
    ~StatsPublisher();

    StatsPublisher(const StatsPublisher&) = delete;
    StatsPublisher& operator=(const StatsPublisher&) = delete;

    void Stop();

private:
    void Run(std::stop_token stopToken);

    StatsCollector& collector_;
    IEventSink& events_;
    std::chrono::milliseconds interval_;
    std::mutex mutex_;
    std::condition_variable_any wake_;
    std::jthread worker_;
};

}
