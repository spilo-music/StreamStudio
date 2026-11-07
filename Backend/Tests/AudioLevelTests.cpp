#include <gtest/gtest.h>

#include "StreamStudio/Audio/AudioMixerService.hpp"
#include "StreamStudio/Obs/SimulatedObsGateway.hpp"
#include "TestSupport.hpp"

using namespace StreamStudio;

TEST(AudioLevelTests, ReportsOneLevelPerChannelWithinRange) {
    SimulatedObsGateway gateway;
    ASSERT_TRUE(gateway.Initialize(ObsSettings{}).has_value());
    const FakeAudioDeviceEnumerator devices;
    const AudioMixerService mixer(gateway, devices);

    const auto levels = mixer.Levels();
    ASSERT_EQ(levels.size(), mixer.List().size());
    for (const auto& level : levels) {
        EXPECT_LE(level.peakDb, 0.0);
        EXPECT_GE(level.rmsDb, -100.0);
        EXPECT_GE(level.peakDb, level.rmsDb);
    }
}

TEST(AudioLevelTests, MutedChannelIsSilent) {
    SimulatedObsGateway gateway;
    ASSERT_TRUE(gateway.Initialize(ObsSettings{}).has_value());
    const FakeAudioDeviceEnumerator devices;
    AudioMixerService mixer(gateway, devices);
    ASSERT_TRUE(mixer.SetMuted("Microphone", true).has_value());

    for (const auto& level : mixer.Levels()) {
        if (level.name == "Microphone") {
            EXPECT_EQ(level.peakDb, -100.0);
            EXPECT_EQ(level.rmsDb, -100.0);
        }
    }
}

TEST(AudioLevelTests, UninitializedGatewayHasNoLevels) {
    SimulatedObsGateway gateway;
    const FakeAudioDeviceEnumerator devices;
    const AudioMixerService mixer(gateway, devices);
    EXPECT_TRUE(mixer.Levels().empty());
}
