#include <gtest/gtest.h>

#include <chrono>
#include <thread>

#include "StreamStudio/Obs/SimulatedObsGateway.hpp"
#include "StreamStudio/Streaming/ReconnectPolicy.hpp"
#include "StreamStudio/Streaming/StreamOutputManager.hpp"
#include "TestSupport.hpp"

using namespace StreamStudio;
using namespace std::chrono_literals;

namespace {

bool WaitForState(const StreamOutputManager& manager, Protocol::StreamState state) {
    for (int attempt = 0; attempt < 200; ++attempt) {
        if (manager.State() == state) {
            return true;
        }
        std::this_thread::sleep_for(10ms);
    }
    return false;
}

StreamTarget ValidTarget() {
    StreamTarget target;
    target.url = "rtmp://localhost/live";
    target.key = "key";
    target.bitrateKbps = 4000;
    return target;
}

}

TEST(ReconnectPolicyTests, DoublesDelayUntilCap) {
    const ReconnectPolicy policy(ReconnectSettings{5, 100ms, 500ms});
    EXPECT_EQ(policy.DelayForAttempt(1), 100ms);
    EXPECT_EQ(policy.DelayForAttempt(2), 200ms);
    EXPECT_EQ(policy.DelayForAttempt(3), 400ms);
    EXPECT_EQ(policy.DelayForAttempt(4), 500ms);
}

TEST(ReconnectPolicyTests, StopsAfterMaxAttempts) {
    const ReconnectPolicy policy(ReconnectSettings{2, 100ms, 500ms});
    EXPECT_TRUE(policy.DelayForAttempt(2).has_value());
    EXPECT_FALSE(policy.DelayForAttempt(3).has_value());
    EXPECT_FALSE(policy.DelayForAttempt(0).has_value());
}

TEST(StreamOutputManagerTests, StartsAndStops) {
    SimulatedObsGateway gateway;
    ASSERT_TRUE(gateway.Initialize(ObsSettings{}).has_value());
    RecordingEventSink events;
    auto logger = MakeSilentLogger();
    StreamOutputManager manager(gateway, events, logger, ReconnectPolicy(ReconnectSettings{3, 10ms, 20ms}));

    ASSERT_TRUE(manager.Start(ValidTarget()).has_value());
    EXPECT_EQ(manager.State(), Protocol::StreamState::Live);
    ASSERT_TRUE(manager.Stop().has_value());
    EXPECT_EQ(manager.State(), Protocol::StreamState::Idle);
}

TEST(StreamOutputManagerTests, RejectsSecondStart) {
    SimulatedObsGateway gateway;
    ASSERT_TRUE(gateway.Initialize(ObsSettings{}).has_value());
    RecordingEventSink events;
    auto logger = MakeSilentLogger();
    StreamOutputManager manager(gateway, events, logger, ReconnectPolicy(ReconnectSettings{3, 10ms, 20ms}));

    ASSERT_TRUE(manager.Start(ValidTarget()).has_value());
    const auto second = manager.Start(ValidTarget());
    ASSERT_FALSE(second.has_value());
    EXPECT_EQ(second.error().code, Protocol::ErrorCode::InvalidState);
}

TEST(StreamOutputManagerTests, RejectsInvalidBitrate) {
    SimulatedObsGateway gateway;
    ASSERT_TRUE(gateway.Initialize(ObsSettings{}).has_value());
    RecordingEventSink events;
    auto logger = MakeSilentLogger();
    StreamOutputManager manager(gateway, events, logger, ReconnectPolicy(ReconnectSettings{3, 10ms, 20ms}));

    StreamTarget target = ValidTarget();
    target.bitrateKbps = 5;
    EXPECT_FALSE(manager.Start(target).has_value());
    EXPECT_EQ(manager.State(), Protocol::StreamState::Idle);
}

TEST(StreamOutputManagerTests, MarksFailedWhenGatewayRefusesToStart) {
    SimulatedObsGateway gateway;
    ASSERT_TRUE(gateway.Initialize(ObsSettings{}).has_value());
    gateway.SetStartStreamFailure(true);
    RecordingEventSink events;
    auto logger = MakeSilentLogger();
    StreamOutputManager manager(gateway, events, logger, ReconnectPolicy(ReconnectSettings{3, 10ms, 20ms}));

    EXPECT_FALSE(manager.Start(ValidTarget()).has_value());
    EXPECT_EQ(manager.State(), Protocol::StreamState::Failed);
}

TEST(StreamOutputManagerTests, ReconnectsAfterConnectionLoss) {
    SimulatedObsGateway gateway;
    ASSERT_TRUE(gateway.Initialize(ObsSettings{}).has_value());
    RecordingEventSink events;
    auto logger = MakeSilentLogger();
    StreamOutputManager manager(gateway, events, logger, ReconnectPolicy(ReconnectSettings{5, 10ms, 20ms}));

    ASSERT_TRUE(manager.Start(ValidTarget()).has_value());
    gateway.SimulateConnectionLoss();
    EXPECT_TRUE(WaitForState(manager, Protocol::StreamState::Live));

    const auto names = events.Names();
    const auto reconnecting = std::count(names.begin(), names.end(), "Stream.StateChanged");
    EXPECT_GE(reconnecting, 4);
}

TEST(StreamOutputManagerTests, FailsWhenReconnectAttemptsExhausted) {
    SimulatedObsGateway gateway;
    ASSERT_TRUE(gateway.Initialize(ObsSettings{}).has_value());
    RecordingEventSink events;
    auto logger = MakeSilentLogger();
    StreamOutputManager manager(gateway, events, logger, ReconnectPolicy(ReconnectSettings{2, 10ms, 20ms}));

    ASSERT_TRUE(manager.Start(ValidTarget()).has_value());
    gateway.SetStartStreamFailure(true);
    gateway.SimulateConnectionLoss();
    EXPECT_TRUE(WaitForState(manager, Protocol::StreamState::Failed));
}

TEST(StreamOutputManagerTests, StopCancelsPendingReconnect) {
    SimulatedObsGateway gateway;
    ASSERT_TRUE(gateway.Initialize(ObsSettings{}).has_value());
    RecordingEventSink events;
    auto logger = MakeSilentLogger();
    StreamOutputManager manager(gateway, events, logger, ReconnectPolicy(ReconnectSettings{5, 2000ms, 4000ms}));

    ASSERT_TRUE(manager.Start(ValidTarget()).has_value());
    gateway.SimulateConnectionLoss();
    ASSERT_TRUE(WaitForState(manager, Protocol::StreamState::Reconnecting));
    ASSERT_TRUE(manager.Stop().has_value());
    std::this_thread::sleep_for(100ms);
    EXPECT_EQ(manager.State(), Protocol::StreamState::Idle);
}
