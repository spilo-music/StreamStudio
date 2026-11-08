#include <gtest/gtest.h>

#include "StreamStudio/Audio/AudioMixerService.hpp"
#include "StreamStudio/Audio/SceneAudioProfiles.hpp"
#include "StreamStudio/Obs/SimulatedObsGateway.hpp"
#include "StreamStudio/Scenes/SceneManager.hpp"
#include "StreamStudio/Scenes/SourceManager.hpp"
#include "StreamStudio/Sources/SourcePropertyService.hpp"
#include "TestSupport.hpp"

using namespace StreamStudio;

namespace {

class SceneAudioTests : public ::testing::Test {
protected:
    SceneAudioTests()
        : profiles(gateway),
          scenes(gateway, events, &profiles),
          mixer(gateway, devices, &profiles),
          properties(gateway, choices, devices),
          sources(gateway, properties) {
        EXPECT_TRUE(gateway.Initialize(ObsSettings{}).has_value());
    }

    double VolumeOf(const std::string& name) {
        for (const auto& channel : mixer.List()) {
            if (channel.name == name) {
                return channel.volume;
            }
        }
        return -1.0;
    }

    SimulatedObsGateway gateway;
    RecordingEventSink events;
    FakeAudioDeviceEnumerator devices;
    FakeSourceChoiceProvider choices;
    SceneAudioProfiles profiles;
    SceneManager scenes;
    AudioMixerService mixer;
    SourcePropertyService properties;
    SourceManager sources;
};

}

TEST_F(SceneAudioTests, EachSceneKeepsItsOwnMixerLevels) {
    ASSERT_TRUE(mixer.SetVolume("Microphone", 1.0).has_value());
    ASSERT_TRUE(scenes.Create("Scene 2").has_value());
    ASSERT_TRUE(scenes.Activate("Scene 2").has_value());
    EXPECT_DOUBLE_EQ(VolumeOf("Microphone"), 1.0);

    ASSERT_TRUE(mixer.SetVolume("Microphone", 0.5).has_value());
    ASSERT_TRUE(mixer.SetMuted("Desktop Audio", true).has_value());

    ASSERT_TRUE(scenes.Activate("Main Scene").has_value());
    EXPECT_DOUBLE_EQ(VolumeOf("Microphone"), 1.0);
    for (const auto& channel : mixer.List()) {
        if (channel.name == "Desktop Audio") {
            EXPECT_FALSE(channel.muted);
        }
    }

    ASSERT_TRUE(scenes.Activate("Scene 2").has_value());
    EXPECT_DOUBLE_EQ(VolumeOf("Microphone"), 0.5);
    for (const auto& channel : mixer.List()) {
        if (channel.name == "Desktop Audio") {
            EXPECT_TRUE(channel.muted);
        }
    }
}

TEST_F(SceneAudioTests, NewScenesStartFromTheActiveScenesLevels) {
    ASSERT_TRUE(mixer.SetVolume("Microphone", 0.25).has_value());
    ASSERT_TRUE(scenes.Create("Scene 2").has_value());
    ASSERT_TRUE(mixer.SetVolume("Microphone", 0.9).has_value());
    ASSERT_TRUE(scenes.Activate("Scene 2").has_value());
    EXPECT_DOUBLE_EQ(VolumeOf("Microphone"), 0.25);
}

TEST_F(SceneAudioTests, MonitoringIsStoredPerScene) {
    ASSERT_TRUE(mixer.SetMonitoring("Microphone", true).has_value());
    ASSERT_TRUE(scenes.Create("Scene 2").has_value());
    ASSERT_TRUE(scenes.Activate("Scene 2").has_value());
    ASSERT_TRUE(mixer.SetMonitoring("Microphone", false).has_value());
    ASSERT_TRUE(scenes.Activate("Main Scene").has_value());
    for (const auto& channel : mixer.List()) {
        if (channel.name == "Microphone") {
            EXPECT_TRUE(channel.monitoring);
        }
    }
    EXPECT_EQ(mixer.SetMonitoring("Ghost", true).error().code, Protocol::ErrorCode::NotFound);
}

TEST_F(SceneAudioTests, SyncOffsetIsValidatedAndStored) {
    ASSERT_TRUE(mixer.SetSyncOffset("Microphone", 250).has_value());
    EXPECT_EQ(mixer.SetSyncOffset("Microphone", -1).error().code, Protocol::ErrorCode::InvalidPayload);
    EXPECT_EQ(mixer.SetSyncOffset("Microphone", 2001).error().code, Protocol::ErrorCode::InvalidPayload);
    EXPECT_EQ(mixer.SetSyncOffset("Ghost", 10).error().code, Protocol::ErrorCode::NotFound);
    for (const auto& channel : mixer.List()) {
        EXPECT_EQ(channel.syncOffsetMs, channel.name == "Microphone" ? 250 : 0);
    }
}

TEST_F(SceneAudioTests, SourcesCanBeReordered) {
    ASSERT_TRUE(sources.Add("Main Scene", "A", "color_source_v3").has_value());
    ASSERT_TRUE(sources.Add("Main Scene", "B", "color_source_v3").has_value());
    ASSERT_TRUE(sources.Add("Main Scene", "C", "color_source_v3").has_value());
    ASSERT_EQ(sources.List("Main Scene")->front().name, "C");

    ASSERT_TRUE(sources.SetOrder("Main Scene", {"A", "C", "B"}).has_value());
    const auto listed = sources.List("Main Scene");
    ASSERT_TRUE(listed.has_value());
    EXPECT_EQ((*listed)[0].name, "A");
    EXPECT_EQ((*listed)[1].name, "C");
    EXPECT_EQ((*listed)[2].name, "B");
}

TEST_F(SceneAudioTests, ReorderingRejectsIncompleteOrUnknownLists) {
    ASSERT_TRUE(sources.Add("Main Scene", "A", "color_source_v3").has_value());
    ASSERT_TRUE(sources.Add("Main Scene", "B", "color_source_v3").has_value());
    EXPECT_EQ(sources.SetOrder("Main Scene", {"A"}).error().code, Protocol::ErrorCode::InvalidPayload);
    EXPECT_EQ(sources.SetOrder("Main Scene", {"A", "A"}).error().code, Protocol::ErrorCode::InvalidPayload);
    EXPECT_EQ(sources.SetOrder("Main Scene", {"A", "Ghost"}).error().code, Protocol::ErrorCode::NotFound);
    EXPECT_EQ(sources.SetOrder("No Scene", {}).error().code, Protocol::ErrorCode::NotFound);
}

TEST_F(SceneAudioTests, NewSourcesStartInTheCentreOfTheCanvas) {
    ASSERT_TRUE(sources.Add("Main Scene", "Label", "text_gdiplus").has_value());
    const auto described = properties.Describe("Main Scene", "Label");
    ASSERT_TRUE(described.has_value());
    EXPECT_EQ(described->values.at("positionX"), nlohmann::json(960.0));
    EXPECT_EQ(described->values.at("positionY"), nlohmann::json(540.0));
    EXPECT_EQ(described->values.at("alignment"), nlohmann::json("Center"));
}
