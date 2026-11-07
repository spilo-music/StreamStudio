#include <gtest/gtest.h>

#include <atomic>
#include <chrono>
#include <thread>

#include "StreamStudio/Ipc/CommandDispatcher.hpp"
#include "StreamStudio/Ipc/FrameBroadcaster.hpp"
#include "StreamStudio/Ipc/Handlers/PreviewCommandHandler.hpp"
#include "StreamStudio/Obs/SimulatedObsGateway.hpp"
#include "StreamStudio/Preview/FrameStreamPreviewService.hpp"
#include "TestSupport.hpp"

using namespace StreamStudio;
using namespace std::chrono_literals;
using nlohmann::json;

namespace {

class CountingSink final : public IFrameSink {
public:
    void Publish(const PreviewFrame& frame) override {
        width = frame.width;
        height = frame.height;
        ++count;
    }

    std::atomic<int> count{0};
    std::atomic<int> width{0};
    std::atomic<int> height{0};
};

class RecordingBroadcaster final : public IBinaryBroadcaster {
public:
    void BroadcastBinary(const std::string& message) override {
        std::lock_guard lock(mutex);
        messages.push_back(message);
    }

    std::size_t Count() {
        std::lock_guard lock(mutex);
        return messages.size();
    }

    std::string At(std::size_t index) {
        std::lock_guard lock(mutex);
        return messages.at(index);
    }

    std::mutex mutex;
    std::vector<std::string> messages;
};

class BlockingBroadcaster final : public IBinaryBroadcaster {
public:
    void BroadcastBinary(const std::string& message) override {
        std::unique_lock lock(mutex);
        messages.push_back(message);
        cv.wait(lock, [this] { return released; });
    }

    void Release() {
        {
            std::lock_guard lock(mutex);
            released = true;
        }
        cv.notify_all();
    }

    std::size_t Count() {
        std::lock_guard lock(mutex);
        return messages.size();
    }

    std::mutex mutex;
    std::condition_variable cv;
    bool released{false};
    std::vector<std::string> messages;
};

template <typename Predicate>
bool WaitFor(Predicate predicate) {
    for (int attempt = 0; attempt < 300; ++attempt) {
        if (predicate()) {
            return true;
        }
        std::this_thread::sleep_for(10ms);
    }
    return false;
}

json Send(CommandDispatcher& dispatcher, const std::string& command, const json& payload) {
    const json request = {{"version", 1}, {"id", "t"}, {"type", "request"}, {"command", command}, {"payload", payload}};
    return json::parse(dispatcher.HandleMessage(request.dump()));
}

PreviewFrame EncodedFrame(const std::vector<std::uint8_t>& bytes, bool keyframe, std::int64_t timestamp) {
    return PreviewFrame{PreviewFrameKind::H264, 1280, 720, 0, bytes.data(), bytes.size(), keyframe, timestamp};
}

}

TEST(PreviewTests, ServiceDeliversFramesWithTheCanvasAspect) {
    SimulatedObsGateway gateway;
    ASSERT_TRUE(gateway.Initialize(ObsSettings{}).has_value());
    CountingSink sink;
    auto logger = MakeSilentLogger();
    FrameStreamPreviewService preview(gateway, sink, logger);

    const auto size = preview.Start(480, 60);
    ASSERT_TRUE(size.has_value());
    EXPECT_EQ(size->width, 480);
    EXPECT_EQ(size->height, 270);
    EXPECT_TRUE(preview.IsActive());
    ASSERT_TRUE(WaitFor([&sink] { return sink.count.load() >= 3; }));
    EXPECT_EQ(sink.width.load(), 480);
    EXPECT_EQ(sink.height.load(), 270);

    preview.Stop();
    EXPECT_FALSE(preview.IsActive());
    const int stoppedAt = sink.count.load();
    std::this_thread::sleep_for(100ms);
    EXPECT_EQ(sink.count.load(), stoppedAt);
}

TEST(PreviewTests, SimulatedPreviewIsCappedToASmallFrameSize) {
    SimulatedObsGateway gateway;
    ASSERT_TRUE(gateway.Initialize(ObsSettings{}).has_value());
    CountingSink sink;
    auto logger = MakeSilentLogger();
    FrameStreamPreviewService preview(gateway, sink, logger);
    const auto size = preview.Start(1920, 60);
    ASSERT_TRUE(size.has_value());
    EXPECT_EQ(size->width, 640);
}

TEST(PreviewTests, StartingAgainRestartsTheStream) {
    SimulatedObsGateway gateway;
    ASSERT_TRUE(gateway.Initialize(ObsSettings{}).has_value());
    CountingSink sink;
    auto logger = MakeSilentLogger();
    FrameStreamPreviewService preview(gateway, sink, logger);

    ASSERT_TRUE(preview.Start(320, 30).has_value());
    const auto second = preview.Start(480, 30);
    ASSERT_TRUE(second.has_value());
    EXPECT_EQ(second->width, 480);
    ASSERT_TRUE(WaitFor([&sink] { return sink.width.load() == 480; }));
}

TEST(PreviewTests, ServiceRejectsOutOfRangeSettings) {
    SimulatedObsGateway gateway;
    ASSERT_TRUE(gateway.Initialize(ObsSettings{}).has_value());
    CountingSink sink;
    auto logger = MakeSilentLogger();
    FrameStreamPreviewService preview(gateway, sink, logger);

    EXPECT_FALSE(preview.Start(10, 30).has_value());
    EXPECT_FALSE(preview.Start(5000, 30).has_value());
    EXPECT_FALSE(preview.Start(640, 0).has_value());
    EXPECT_FALSE(preview.Start(640, 120).has_value());
    EXPECT_FALSE(preview.IsActive());
}

TEST(PreviewTests, BroadcasterEncodesRawFramesWithKindAndSizeHeader) {
    RecordingBroadcaster broadcaster;
    FrameBroadcaster frames(broadcaster);
    std::vector<std::uint8_t> pixels(4 * 2 * 2 + 8, 7);
    frames.Publish(PreviewFrame{PreviewFrameKind::RawRgba, 2, 2, 4 * 2 + 8, pixels.data(), pixels.size(), false, 0});

    ASSERT_TRUE(WaitFor([&broadcaster] { return broadcaster.Count() >= 1; }));
    const std::string message = broadcaster.At(0);
    ASSERT_EQ(message.size(), 9u + 2u * 2u * 4u);
    EXPECT_EQ(static_cast<unsigned char>(message[0]), 1);
    EXPECT_EQ(static_cast<unsigned char>(message[1]), 2);
    EXPECT_EQ(static_cast<unsigned char>(message[5]), 2);
    EXPECT_EQ(static_cast<unsigned char>(message[9]), 7);
}

TEST(PreviewTests, BroadcasterEncodesH264PacketsWithFlagsAndTimestamp) {
    RecordingBroadcaster broadcaster;
    FrameBroadcaster frames(broadcaster);
    const std::vector<std::uint8_t> payload = {0, 0, 0, 1, 0x67, 0x4D, 0x40, 0x1F};
    frames.Publish(EncodedFrame(payload, true, 0x0102));

    ASSERT_TRUE(WaitFor([&broadcaster] { return broadcaster.Count() >= 1; }));
    const std::string message = broadcaster.At(0);
    ASSERT_EQ(message.size(), 10u + payload.size());
    EXPECT_EQ(static_cast<unsigned char>(message[0]), 3);
    EXPECT_EQ(static_cast<unsigned char>(message[1]), 1);
    EXPECT_EQ(static_cast<unsigned char>(message[2]), 0x02);
    EXPECT_EQ(static_cast<unsigned char>(message[3]), 0x01);
    EXPECT_EQ(static_cast<unsigned char>(message[10 + 4]), 0x67);
}

TEST(PreviewTests, BroadcasterDropsDeltaPacketsUntilTheFirstKeyframe) {
    RecordingBroadcaster broadcaster;
    FrameBroadcaster frames(broadcaster);
    const std::vector<std::uint8_t> payload = {1, 2, 3};
    frames.Publish(EncodedFrame(payload, false, 1));
    frames.Publish(EncodedFrame(payload, true, 2));
    frames.Publish(EncodedFrame(payload, false, 3));

    ASSERT_TRUE(WaitFor([&broadcaster] { return broadcaster.Count() >= 2; }));
    std::this_thread::sleep_for(50ms);
    EXPECT_EQ(broadcaster.Count(), 2u);
    EXPECT_EQ(static_cast<unsigned char>(broadcaster.At(0)[1]), 1);
    EXPECT_EQ(static_cast<unsigned char>(broadcaster.At(1)[1]), 0);
}

TEST(PreviewTests, BroadcasterKeepsOnlyTheLatestRawFrameForASlowConsumer) {
    BlockingBroadcaster broadcaster;
    {
        FrameBroadcaster frames(broadcaster);
        std::vector<std::uint8_t> first(16, 1);
        frames.Publish(PreviewFrame{PreviewFrameKind::RawRgba, 2, 2, 8, first.data(), first.size(), false, 0});
        ASSERT_TRUE(WaitFor([&broadcaster] { return broadcaster.Count() == 1; }));
        for (std::uint8_t value = 2; value <= 6; ++value) {
            std::vector<std::uint8_t> frame(16, value);
            frames.Publish(PreviewFrame{PreviewFrameKind::RawRgba, 2, 2, 8, frame.data(), frame.size(), false, 0});
        }
        broadcaster.Release();
        ASSERT_TRUE(WaitFor([&broadcaster] { return broadcaster.Count() == 2; }));
        frames.Stop();
    }
    ASSERT_EQ(broadcaster.messages.size(), 2u);
    EXPECT_EQ(static_cast<unsigned char>(broadcaster.messages[1][9]), 6);
}

TEST(PreviewTests, BroadcasterRecoversFromQueueOverflowAtTheNextKeyframe) {
    BlockingBroadcaster broadcaster;
    {
        FrameBroadcaster frames(broadcaster);
        const std::vector<std::uint8_t> payload = {9, 9};
        frames.Publish(EncodedFrame(payload, true, 0));
        ASSERT_TRUE(WaitFor([&broadcaster] { return broadcaster.Count() == 1; }));
        for (std::size_t index = 0; index < FrameBroadcaster::MaximumQueuedPackets + 5; ++index) {
            frames.Publish(EncodedFrame(payload, false, static_cast<std::int64_t>(index) + 1));
        }
        frames.Publish(EncodedFrame(payload, true, 1000));
        frames.Publish(EncodedFrame(payload, false, 1001));
        broadcaster.Release();
        ASSERT_TRUE(WaitFor([&broadcaster] { return broadcaster.Count() >= 3; }));
        std::this_thread::sleep_for(50ms);
        frames.Stop();
    }
    ASSERT_EQ(broadcaster.messages.size(), 3u);
    EXPECT_EQ(static_cast<unsigned char>(broadcaster.messages[0][1]), 1);
    EXPECT_EQ(static_cast<unsigned char>(broadcaster.messages[1][1]), 1);
    EXPECT_EQ(static_cast<unsigned char>(broadcaster.messages[2][1]), 0);
}

TEST(PreviewTests, CommandsStartAndStopThePreview) {
    SimulatedObsGateway gateway;
    ASSERT_TRUE(gateway.Initialize(ObsSettings{}).has_value());
    CountingSink sink;
    auto logger = MakeSilentLogger();
    FrameStreamPreviewService preview(gateway, sink, logger);
    CommandDispatcher dispatcher;
    ASSERT_TRUE(dispatcher.Register(std::make_unique<PreviewCommandHandler>(preview)).has_value());

    const auto started = Send(dispatcher, "Preview.Start", {{"width", 480}, {"fps", 30}});
    ASSERT_TRUE(started["ok"].get<bool>());
    EXPECT_EQ(started["payload"]["frameWidth"], 480);
    EXPECT_EQ(started["payload"]["frameHeight"], 270);
    EXPECT_TRUE(Send(dispatcher, "Preview.GetInfo", json::object())["payload"]["active"].get<bool>());

    ASSERT_TRUE(Send(dispatcher, "Preview.Stop", json::object())["ok"].get<bool>());
    EXPECT_FALSE(Send(dispatcher, "Preview.GetInfo", json::object())["payload"]["active"].get<bool>());

    const auto rejected = Send(dispatcher, "Preview.Start", {{"width", 1}, {"fps", 30}});
    EXPECT_FALSE(rejected["ok"].get<bool>());
    EXPECT_EQ(rejected["error"]["code"], "InvalidPayload");
}

TEST(PreviewTests, BroadcasterEncodesSharedFrameSignals) {
    RecordingBroadcaster broadcaster;
    FrameBroadcaster frames(broadcaster);
    PreviewFrame signal;
    signal.kind = PreviewFrameKind::SharedSignal;
    signal.width = 3;
    signal.timestampUs = 0x0102030405;
    frames.Publish(signal);

    ASSERT_TRUE(WaitFor([&broadcaster] { return broadcaster.Count() >= 1; }));
    const std::string message = broadcaster.At(0);
    ASSERT_EQ(message.size(), 10u);
    EXPECT_EQ(static_cast<unsigned char>(message[0]), 4);
    EXPECT_EQ(static_cast<unsigned char>(message[1]), 3);
    EXPECT_EQ(static_cast<unsigned char>(message[2]), 0x05);
    EXPECT_EQ(static_cast<unsigned char>(message[6]), 0x01);
}

TEST(PreviewTests, SharedPreviewIsUnavailableWithoutAGpuGateway) {
    SimulatedObsGateway gateway;
    ASSERT_TRUE(gateway.Initialize(ObsSettings{}).has_value());
    CountingSink sink;
    auto logger = MakeSilentLogger();
    FrameStreamPreviewService preview(gateway, sink, logger, 1234);
    EXPECT_EQ(preview.Mode(), Protocol::PreviewMode::FrameStream);
    const auto started = preview.StartShared();
    ASSERT_FALSE(started.has_value());
    EXPECT_EQ(started.error().code, Protocol::ErrorCode::InvalidState);
    EXPECT_FALSE(preview.IsActive());

    CommandDispatcher dispatcher;
    ASSERT_TRUE(dispatcher.Register(std::make_unique<PreviewCommandHandler>(preview)).has_value());
    EXPECT_FALSE(Send(dispatcher, "Preview.StartShared", json::object())["ok"].get<bool>());
    EXPECT_TRUE(Send(dispatcher, "Preview.StopShared", json::object())["ok"].get<bool>());
}
