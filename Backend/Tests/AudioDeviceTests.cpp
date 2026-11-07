#include <gtest/gtest.h>

#include <algorithm>

#include "StreamStudio/Audio/AudioMixerService.hpp"
#include "StreamStudio/Obs/SimulatedObsGateway.hpp"
#include "TestSupport.hpp"

using namespace StreamStudio;

namespace {

class AudioDeviceTests : public ::testing::Test {
protected:
    AudioDeviceTests() : mixer(gateway, devices) {
        EXPECT_TRUE(gateway.Initialize(ObsSettings{}).has_value());
    }

    std::string DeviceOf(const std::string& channelName) const {
        for (const auto& channel : mixer.List()) {
            if (channel.name == channelName) {
                return channel.deviceId;
            }
        }
        return {};
    }

    SimulatedObsGateway gateway;
    FakeAudioDeviceEnumerator devices;
    AudioMixerService mixer;
};

}

TEST_F(AudioDeviceTests, ListsDefaultEntriesBeforeSystemDevices) {
    const auto listed = mixer.ListDevices();
    ASSERT_TRUE(listed.has_value());
    EXPECT_EQ(listed->size(), 4u);
    EXPECT_EQ(listed->front().id, "default");
    const auto inputs = std::count_if(listed->begin(), listed->end(), [](const Protocol::AudioDeviceInfo& device) {
        return device.kind == Protocol::AudioDeviceKind::Input;
    });
    EXPECT_EQ(inputs, 3);
}

TEST_F(AudioDeviceTests, ChannelsStartOnDefaultDevice) {
    EXPECT_EQ(DeviceOf("Microphone"), "default");
    EXPECT_EQ(DeviceOf("Desktop Audio"), "default");
}

TEST_F(AudioDeviceTests, SwitchesMicrophoneToKnownInputDevice) {
    ASSERT_TRUE(mixer.SetDevice("Microphone", "mic-usb").has_value());
    EXPECT_EQ(DeviceOf("Microphone"), "mic-usb");
    ASSERT_TRUE(mixer.SetDevice("Microphone", "default").has_value());
    EXPECT_EQ(DeviceOf("Microphone"), "default");
}

TEST_F(AudioDeviceTests, RejectsUnknownDevice) {
    const auto status = mixer.SetDevice("Microphone", "does-not-exist");
    ASSERT_FALSE(status.has_value());
    EXPECT_EQ(status.error().code, Protocol::ErrorCode::InvalidPayload);
    EXPECT_EQ(DeviceOf("Microphone"), "default");
}

TEST_F(AudioDeviceTests, RejectsOutputDeviceOnInputChannel) {
    const auto status = mixer.SetDevice("Microphone", "speakers");
    ASSERT_FALSE(status.has_value());
    EXPECT_EQ(status.error().code, Protocol::ErrorCode::InvalidPayload);
}

TEST_F(AudioDeviceTests, DesktopAudioListsOnlyMonitorOutputs) {
    const auto listed = mixer.ListDevices();
    ASSERT_TRUE(listed.has_value());
    int outputs = 0;
    for (const auto& device : *listed) {
        if (device.kind == Protocol::AudioDeviceKind::Output) {
            ++outputs;
            EXPECT_TRUE(device.isMonitor);
            EXPECT_NE(device.id, "default");
        }
    }
    EXPECT_EQ(outputs, 1);
}

TEST_F(AudioDeviceTests, RejectsNonMonitorOutputsOnDesktopChannel) {
    for (const char* id : {"virtual-mic-out", "speakers"}) {
        const auto status = mixer.SetDevice("Desktop Audio", id);
        ASSERT_FALSE(status.has_value());
        EXPECT_EQ(status.error().code, Protocol::ErrorCode::InvalidPayload);
    }
}

TEST_F(AudioDeviceTests, RejectsSystemDefaultOnDesktopChannel) {
    const auto status = mixer.SetDevice("Desktop Audio", "default");
    ASSERT_FALSE(status.has_value());
    EXPECT_EQ(status.error().code, Protocol::ErrorCode::InvalidPayload);
}

TEST_F(AudioDeviceTests, AcceptsMonitorOutputOnDesktopChannel) {
    ASSERT_TRUE(mixer.SetDevice("Desktop Audio", "monitor-hdmi").has_value());
    EXPECT_EQ(DeviceOf("Desktop Audio"), "monitor-hdmi");
}

TEST_F(AudioDeviceTests, RejectsUnknownChannel) {
    const auto status = mixer.SetDevice("Line In", "mic-usb");
    ASSERT_FALSE(status.has_value());
    EXPECT_EQ(status.error().code, Protocol::ErrorCode::NotFound);
}
