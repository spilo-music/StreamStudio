#include <gtest/gtest.h>

#include <chrono>
#include <thread>

#include "StreamStudio/Obs/SimulatedObsGateway.hpp"
#include "StreamStudio/Streaming/OutputSettingsService.hpp"
#include "StreamStudio/Streaming/ReconnectPolicy.hpp"
#include "StreamStudio/Streaming/StreamOutputManager.hpp"
#include "TestSupport.hpp"

using namespace StreamStudio;
using namespace std::chrono_literals;

namespace {

Protocol::OutputConfigureRequest ValidOutput() {
    Protocol::OutputConfigureRequest request;
    request.encoder = Protocol::VideoEncoder::X264;
    request.audioBitrateKbps = 160;
    request.keyframeSeconds = 2;
    request.recordingFormat = "mkv";
    request.recordingBitrateKbps = 8000;
    request.reconnectEnabled = true;
    request.reconnectDelaySeconds = 1;
    request.reconnectMaxAttempts = 5;
    return request;
}

Protocol::VideoConfigureRequest ValidVideo() {
    Protocol::VideoConfigureRequest request;
    request.baseWidth = 1280;
    request.baseHeight = 720;
    request.outputWidth = 1280;
    request.outputHeight = 720;
    request.fps = 30;
    request.downscaleFilter = Protocol::ScaleFilter::Lanczos;
    return request;
}

class OutputSettingsTests : public ::testing::Test {
protected:
    OutputSettingsTests()
        : logger(MakeSilentLogger()),
          stream(gateway, events, logger, ReconnectPolicy(ReconnectSettings{3, 10ms, 20ms})),
          service(gateway, stream) {
        EXPECT_TRUE(gateway.Initialize(ObsSettings{}).has_value());
    }

    SimulatedObsGateway gateway;
    RecordingEventSink events;
    Logger logger;
    StreamOutputManager stream;
    OutputSettingsService service;
};

}

TEST_F(OutputSettingsTests, AcceptsValidSettings) {
    EXPECT_TRUE(service.ConfigureOutput(ValidOutput()).has_value());
    const auto applied = service.ConfigureVideo(ValidVideo());
    ASSERT_TRUE(applied.has_value());
    EXPECT_EQ(applied->canvasWidth, 1280);
    EXPECT_EQ(applied->canvasHeight, 720);
}

TEST_F(OutputSettingsTests, RejectsOutOfRangeOutputValues) {
    auto request = ValidOutput();
    request.audioBitrateKbps = 8;
    EXPECT_FALSE(service.ConfigureOutput(request).has_value());
    request = ValidOutput();
    request.keyframeSeconds = 99;
    EXPECT_FALSE(service.ConfigureOutput(request).has_value());
    request = ValidOutput();
    request.recordingFormat = "exe";
    EXPECT_FALSE(service.ConfigureOutput(request).has_value());
    request = ValidOutput();
    request.recordingBitrateKbps = 10;
    EXPECT_FALSE(service.ConfigureOutput(request).has_value());
    request = ValidOutput();
    request.reconnectDelaySeconds = 0;
    EXPECT_FALSE(service.ConfigureOutput(request).has_value());
}

TEST_F(OutputSettingsTests, RejectsInvalidVideoValues) {
    auto request = ValidVideo();
    request.baseWidth = 1281;
    EXPECT_FALSE(service.ConfigureVideo(request).has_value());
    request = ValidVideo();
    request.outputHeight = 100;
    EXPECT_FALSE(service.ConfigureVideo(request).has_value());
    request = ValidVideo();
    request.fps = 0;
    EXPECT_FALSE(service.ConfigureVideo(request).has_value());
    request = ValidVideo();
    request.baseWidth = 99999;
    EXPECT_FALSE(service.ConfigureVideo(request).has_value());
}

TEST_F(OutputSettingsTests, VideoCannotChangeWhileStreaming) {
    StreamTarget target;
    target.url = "rtmp://localhost/live";
    target.key = "key";
    ASSERT_TRUE(stream.Start(target).has_value());
    const auto applied = service.ConfigureVideo(ValidVideo());
    ASSERT_FALSE(applied.has_value());
    EXPECT_EQ(applied.error().code, Protocol::ErrorCode::InvalidState);
}

TEST_F(OutputSettingsTests, DisabledReconnectFailsTheStreamImmediately) {
    auto request = ValidOutput();
    request.reconnectEnabled = false;
    ASSERT_TRUE(service.ConfigureOutput(request).has_value());

    StreamTarget target;
    target.url = "rtmp://localhost/live";
    target.key = "key";
    ASSERT_TRUE(stream.Start(target).has_value());
    gateway.SimulateConnectionLoss();
    for (int attempt = 0; attempt < 100 && stream.State() == Protocol::StreamState::Live; ++attempt) {
        std::this_thread::sleep_for(10ms);
    }
    EXPECT_EQ(stream.State(), Protocol::StreamState::Failed);
}
