#pragma once

#include <condition_variable>
#include <deque>
#include <mutex>
#include <string>
#include <thread>

#include "StreamStudio/Ipc/IBinaryBroadcaster.hpp"
#include "StreamStudio/Preview/IFrameSink.hpp"

namespace StreamStudio {

class FrameBroadcaster final : public IFrameSink {
public:
    static constexpr std::size_t MaximumQueuedPackets = 120;

    explicit FrameBroadcaster(IBinaryBroadcaster& broadcaster);
    ~FrameBroadcaster() override;

    FrameBroadcaster(const FrameBroadcaster&) = delete;
    FrameBroadcaster& operator=(const FrameBroadcaster&) = delete;

    void Publish(const PreviewFrame& frame) override;
    void Stop();

private:
    void PublishRaw(const PreviewFrame& frame);
    void PublishEncoded(const PreviewFrame& frame);
    void PublishSignal(const PreviewFrame& frame);
    void Run(std::stop_token stopToken);

    IBinaryBroadcaster& broadcaster_;
    std::mutex mutex_;
    std::condition_variable_any wake_;
    std::string pendingRaw_;
    bool hasRaw_{false};
    std::string pendingSignal_;
    bool hasSignal_{false};
    std::deque<std::string> encoded_;
    bool waitingForKeyframe_{true};
    std::jthread worker_;
};

}
