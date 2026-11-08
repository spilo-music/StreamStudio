#include <gtest/gtest.h>

#include <algorithm>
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

namespace {

StreamTarget MultiTarget() {
    StreamTarget target;
    target.bitrateKbps = 6000;
    target.destinations.push_back(StreamDestinationTarget{"twitch", Protocol::StreamProtocol::Rtmp, "rtmp://live.example/app", "k1"});
    target.destinations.push_back(StreamDestinationTarget{"youtube", Protocol::StreamProtocol::Rtmp, "rtmp://a.example/live2", "k2"});
    return target;
}

Protocol::DestinationState StateOf(const StreamOutputManager& manager, const std::string& id) {
    for (const auto& item : manager.Destinations()) {
        if (item.id == id) {
            return item.state;
        }
    }
    return Protocol::DestinationState::Stopped;
}

}

TEST(StreamOutputManagerTests, StartsEveryDestinationAndReportsTheirStates) {
    SimulatedObsGateway gateway;
    ASSERT_TRUE(gateway.Initialize(ObsSettings{}).has_value());
    RecordingEventSink events;
    auto logger = MakeSilentLogger();
    StreamOutputManager manager(gateway, events, logger, ReconnectPolicy(ReconnectSettings{3, 10ms, 20ms}));

    ASSERT_TRUE(manager.Start(MultiTarget()).has_value());
    EXPECT_EQ(manager.State(), Protocol::StreamState::Live);
    EXPECT_EQ(StateOf(manager, "twitch"), Protocol::DestinationState::Live);
    EXPECT_EQ(StateOf(manager, "youtube"), Protocol::DestinationState::Live);
    const auto names = events.Names();
    EXPECT_NE(std::find(names.begin(), names.end(), std::string("Stream.DestinationsChanged")), names.end());

    ASSERT_TRUE(manager.Stop().has_value());
    EXPECT_EQ(manager.State(), Protocol::StreamState::Idle);
    EXPECT_EQ(StateOf(manager, "twitch"), Protocol::DestinationState::Stopped);
}

TEST(StreamOutputManagerTests, OneFailingDestinationDoesNotStopTheOthers) {
    SimulatedObsGateway gateway;
    ASSERT_TRUE(gateway.Initialize(ObsSettings{}).has_value());
    RecordingEventSink events;
    auto logger = MakeSilentLogger();
    StreamOutputManager manager(gateway, events, logger, ReconnectPolicy(ReconnectSettings{3, 10ms, 20ms}));

    ASSERT_TRUE(manager.Start(MultiTarget()).has_value());
    gateway.SimulateConnectionLoss("youtube");
    EXPECT_EQ(StateOf(manager, "youtube"), Protocol::DestinationState::Failed);
    EXPECT_EQ(StateOf(manager, "twitch"), Protocol::DestinationState::Live);
    EXPECT_EQ(manager.State(), Protocol::StreamState::Live);

    gateway.SimulateConnectionLoss("twitch");
    EXPECT_EQ(manager.State(), Protocol::StreamState::Failed);
}

TEST(StreamOutputManagerTests, RejectsBadDestinationLists) {
    SimulatedObsGateway gateway;
    ASSERT_TRUE(gateway.Initialize(ObsSettings{}).has_value());
    RecordingEventSink events;
    auto logger = MakeSilentLogger();
    StreamOutputManager manager(gateway, events, logger, ReconnectPolicy(ReconnectSettings{3, 10ms, 20ms}));

    StreamTarget duplicate = MultiTarget();
    duplicate.destinations[1].id = "twitch";
    EXPECT_FALSE(manager.Start(duplicate).has_value());

    StreamTarget empty = MultiTarget();
    empty.destinations[0].url.clear();
    EXPECT_FALSE(manager.Start(empty).has_value());

    StreamTarget unnamed = MultiTarget();
    unnamed.destinations[0].id.clear();
    EXPECT_FALSE(manager.Start(unnamed).has_value());

    StreamTarget many = MultiTarget();
    for (int index = 0; index < 8; ++index) {
        many.destinations.push_back(StreamDestinationTarget{"extra" + std::to_string(index), Protocol::StreamProtocol::Rtmp, "rtmp://x/y", "k"});
    }
    EXPECT_FALSE(manager.Start(many).has_value());
    EXPECT_EQ(manager.State(), Protocol::StreamState::Idle);
}
