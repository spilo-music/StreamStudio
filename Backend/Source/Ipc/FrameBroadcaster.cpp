#include "StreamStudio/Ipc/FrameBroadcaster.hpp"

#include <cstdint>
#include <cstring>

namespace StreamStudio {

namespace {

constexpr char RawKind = 1;
constexpr char EncodedKind = 3;
constexpr char SignalKind = 4;
constexpr std::size_t SignalSize = 10;
constexpr std::size_t RawHeaderSize = 9;
constexpr std::size_t EncodedHeaderSize = 10;

void WriteUint32(char* destination, std::uint32_t value) {
    for (int index = 0; index < 4; ++index) {
        destination[index] = static_cast<char>((value >> (8 * index)) & 0xFF);
    }
}

void WriteUint64(char* destination, std::uint64_t value) {
    for (int index = 0; index < 8; ++index) {
        destination[index] = static_cast<char>((value >> (8 * index)) & 0xFF);
    }
}

}

FrameBroadcaster::FrameBroadcaster(IBinaryBroadcaster& broadcaster) : broadcaster_(broadcaster) {
    worker_ = std::jthread([this](std::stop_token stopToken) { Run(stopToken); });
}

FrameBroadcaster::~FrameBroadcaster() {
    Stop();
}

void FrameBroadcaster::Stop() {
    worker_.request_stop();
    wake_.notify_all();
    if (worker_.joinable()) {
        worker_.join();
    }
}

void FrameBroadcaster::Publish(const PreviewFrame& frame) {
    if (frame.kind == PreviewFrameKind::SharedSignal) {
        PublishSignal(frame);
        return;
    }
    if (frame.data == nullptr) {
        return;
    }
    if (frame.kind == PreviewFrameKind::H264) {
        PublishEncoded(frame);
    } else {
        PublishRaw(frame);
    }
}

void FrameBroadcaster::PublishRaw(const PreviewFrame& frame) {
    if (frame.width <= 0 || frame.height <= 0) {
        return;
    }
    const auto width = static_cast<std::size_t>(frame.width);
    const auto height = static_cast<std::size_t>(frame.height);
    const std::size_t rowBytes = width * 4;
    std::string message(RawHeaderSize + rowBytes * height, '\0');
    message[0] = RawKind;
    WriteUint32(message.data() + 1, static_cast<std::uint32_t>(frame.width));
    WriteUint32(message.data() + 5, static_cast<std::uint32_t>(frame.height));
    char* destination = message.data() + RawHeaderSize;
    for (std::size_t row = 0; row < height; ++row) {
        std::memcpy(destination + row * rowBytes, frame.data + row * frame.stride, rowBytes);
    }
    {
        std::lock_guard lock(mutex_);
        pendingRaw_ = std::move(message);
        hasRaw_ = true;
    }
    wake_.notify_one();
}

void FrameBroadcaster::PublishSignal(const PreviewFrame& frame) {
    std::string message(SignalSize, '\0');
    message[0] = SignalKind;
    message[1] = static_cast<char>(frame.width);
    WriteUint64(message.data() + 2, static_cast<std::uint64_t>(frame.timestampUs));
    {
        std::lock_guard lock(mutex_);
        pendingSignal_ = std::move(message);
        hasSignal_ = true;
    }
    wake_.notify_one();
}

void FrameBroadcaster::PublishEncoded(const PreviewFrame& frame) {
    if (frame.size == 0) {
        return;
    }
    std::string message(EncodedHeaderSize + frame.size, '\0');
    message[0] = EncodedKind;
    message[1] = frame.keyframe ? 1 : 0;
    WriteUint64(message.data() + 2, static_cast<std::uint64_t>(frame.timestampUs));
    std::memcpy(message.data() + EncodedHeaderSize, frame.data, frame.size);
    {
        std::lock_guard lock(mutex_);
        if (frame.keyframe) {
            waitingForKeyframe_ = false;
        } else if (waitingForKeyframe_) {
            return;
        }
        if (encoded_.size() >= MaximumQueuedPackets) {
            encoded_.clear();
            waitingForKeyframe_ = !frame.keyframe;
            if (waitingForKeyframe_) {
                return;
            }
        }
        encoded_.push_back(std::move(message));
    }
    wake_.notify_one();
}

void FrameBroadcaster::Run(std::stop_token stopToken) {
    while (!stopToken.stop_requested()) {
        std::string message;
        {
            std::unique_lock lock(mutex_);
            if (!wake_.wait(lock, stopToken, [this] { return hasRaw_ || hasSignal_ || !encoded_.empty(); })) {
                return;
            }
            if (!encoded_.empty()) {
                message = std::move(encoded_.front());
                encoded_.pop_front();
            } else if (hasSignal_) {
                message = std::move(pendingSignal_);
                hasSignal_ = false;
            } else {
                message = std::move(pendingRaw_);
                hasRaw_ = false;
            }
        }
        try {
            broadcaster_.BroadcastBinary(message);
        } catch (...) {
        }
    }
}

}
