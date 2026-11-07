#pragma once

#include <chrono>
#include <condition_variable>
#include <mutex>
#include <thread>

#include "StreamStudio/Audio/IAudioMixerService.hpp"
#include "StreamStudio/Core/IEventSink.hpp"

namespace StreamStudio {

class AudioLevelPublisher {
public:
    AudioLevelPublisher(const IAudioMixerService& mixer, IEventSink& events, std::chrono::milliseconds interval);
    ~AudioLevelPublisher();

    AudioLevelPublisher(const AudioLevelPublisher&) = delete;
    AudioLevelPublisher& operator=(const AudioLevelPublisher&) = delete;

    void Stop();

private:
    void Run(std::stop_token stopToken);

    const IAudioMixerService& mixer_;
    IEventSink& events_;
    std::chrono::milliseconds interval_;
    std::mutex mutex_;
    std::condition_variable_any wake_;
    std::jthread worker_;
};

}
