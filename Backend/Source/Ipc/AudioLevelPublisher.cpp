#include "StreamStudio/Ipc/AudioLevelPublisher.hpp"

namespace StreamStudio {

AudioLevelPublisher::AudioLevelPublisher(const IAudioMixerService& mixer, IEventSink& events,
                                         std::chrono::milliseconds interval)
    : mixer_(mixer), events_(events), interval_(interval) {
    worker_ = std::jthread([this](std::stop_token stopToken) { Run(stopToken); });
}

AudioLevelPublisher::~AudioLevelPublisher() {
    Stop();
}

void AudioLevelPublisher::Stop() {
    worker_.request_stop();
    wake_.notify_all();
    if (worker_.joinable()) {
        worker_.join();
    }
}

void AudioLevelPublisher::Run(std::stop_token stopToken) {
    while (!stopToken.stop_requested()) {
        try {
            Protocol::AudioLevelsUpdated update;
            update.levels = mixer_.Levels();
            if (!update.levels.empty()) {
                events_.Publish(Protocol::EventNames::AudioLevelsUpdated, update);
            }
        } catch (...) {
        }
        std::unique_lock lock(mutex_);
        wake_.wait_for(lock, stopToken, interval_, [] { return false; });
    }
}

}
