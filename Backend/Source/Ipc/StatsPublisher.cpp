#include "StreamStudio/Ipc/StatsPublisher.hpp"

namespace StreamStudio {

StatsPublisher::StatsPublisher(StatsCollector& collector, IEventSink& events, std::chrono::milliseconds interval)
    : collector_(collector), events_(events), interval_(interval) {
    worker_ = std::jthread([this](std::stop_token stopToken) { Run(stopToken); });
}

StatsPublisher::~StatsPublisher() {
    Stop();
}

void StatsPublisher::Stop() {
    worker_.request_stop();
    wake_.notify_all();
    if (worker_.joinable()) {
        worker_.join();
    }
}

void StatsPublisher::Run(std::stop_token stopToken) {
    while (!stopToken.stop_requested()) {
        try {
            events_.Publish(Protocol::EventNames::StatsUpdated, collector_.Collect());
        } catch (...) {
        }
        std::unique_lock lock(mutex_);
        wake_.wait_for(lock, stopToken, interval_, [] { return false; });
    }
}

}
