#include <gtest/gtest.h>

#include "StreamStudio/Audio/AudioFilterCatalog.hpp"
#include "StreamStudio/Audio/AudioMixerService.hpp"
#include "StreamStudio/Obs/SimulatedObsGateway.hpp"
#include "StreamStudio/Scenes/SceneManager.hpp"
#include "TestSupport.hpp"

using namespace StreamStudio;
using json = nlohmann::json;

namespace {

class AudioFilterTests : public ::testing::Test {
protected:
    AudioFilterTests() : mixer(gateway, devices, nullptr), scenes(gateway, events, nullptr) {
        EXPECT_TRUE(gateway.Initialize(ObsSettings{}).has_value());
    }

    SimulatedObsGateway gateway;
    FakeAudioDeviceEnumerator devices;
    RecordingEventSink events;
    AudioMixerService mixer;
    SceneManager scenes;
};

}

TEST(AudioFilterCatalogTests, DefaultsCoverEveryDeclaredSetting) {
    for (const auto& definition : AudioFilterCatalog::All()) {
        const json defaults = AudioFilterCatalog::Defaults(definition);
        for (const auto& number : definition.numbers) {
            ASSERT_TRUE(defaults.contains(number.key)) << definition.kind << " " << number.key;
            EXPECT_GE(defaults[number.key].get<double>(), number.minimum);
            EXPECT_LE(defaults[number.key].get<double>(), number.maximum);
        }
        EXPECT_TRUE(AudioFilterCatalog::Normalize(definition, json::object()).has_value()) << definition.kind;
    }
}

TEST(AudioFilterCatalogTests, NoiseGateAllowsTheRealPluginsFullThresholdRange) {
    const AudioFilterDefinition* gate = AudioFilterCatalog::Find("noise_gate");
    ASSERT_NE(gate, nullptr);
    const auto deep = AudioFilterCatalog::Normalize(*gate, {{"open_threshold", -90}, {"close_threshold", -95}});
    ASSERT_TRUE(deep.has_value());
    EXPECT_EQ((*deep)["open_threshold"].get<double>(), -90.0);
    EXPECT_EQ((*deep)["close_threshold"].get<double>(), -95.0);
    EXPECT_FALSE(AudioFilterCatalog::Normalize(*gate, {{"open_threshold", -97}}).has_value());
}

TEST(AudioFilterCatalogTests, CompressorDefaultsToATenToOneRatio) {
    const AudioFilterDefinition* compressor = AudioFilterCatalog::Find("compressor");
    ASSERT_NE(compressor, nullptr);
    EXPECT_EQ(AudioFilterCatalog::Defaults(*compressor)["ratio"].get<double>(), 10.0);
}

TEST(AudioFilterCatalogTests, NormalizeRejectsBadValues) {
    const AudioFilterDefinition* gate = AudioFilterCatalog::Find("noise_gate");
    ASSERT_NE(gate, nullptr);
    EXPECT_FALSE(AudioFilterCatalog::Normalize(*gate, {{"unknown", 1}}).has_value());
    EXPECT_FALSE(AudioFilterCatalog::Normalize(*gate, {{"open_threshold", "loud"}}).has_value());
    EXPECT_FALSE(AudioFilterCatalog::Normalize(*gate, {{"open_threshold", 12}}).has_value());
    EXPECT_FALSE(AudioFilterCatalog::Normalize(*gate, {{"open_threshold", -40}, {"close_threshold", -20}}).has_value());
    EXPECT_FALSE(AudioFilterCatalog::Normalize(*gate, json::array()).has_value());
    const auto merged = AudioFilterCatalog::Normalize(*gate, {{"open_threshold", -20}});
    ASSERT_TRUE(merged.has_value());
    EXPECT_EQ((*merged)["open_threshold"].get<double>(), -20.0);
    EXPECT_EQ((*merged)["hold_time"].get<double>(), 200.0);

    const AudioFilterDefinition* suppress = AudioFilterCatalog::Find("noise_suppress");
    ASSERT_NE(suppress, nullptr);
    EXPECT_TRUE(AudioFilterCatalog::Normalize(*suppress, {{"method", "speex"}}).has_value());
    EXPECT_FALSE(AudioFilterCatalog::Normalize(*suppress, {{"method", "other"}}).has_value());
    EXPECT_EQ(AudioFilterCatalog::Find("missing"), nullptr);
}

TEST_F(AudioFilterTests, ListsEveryFilterOffByDefault) {
    const auto filters = mixer.ListFilters("Microphone");
    ASSERT_TRUE(filters.has_value());
    ASSERT_EQ(filters->size(), AudioFilterCatalog::All().size());
    EXPECT_EQ(filters->front().kind, "noise_suppress");
    for (const auto& filter : *filters) {
        EXPECT_FALSE(filter.enabled);
        EXPECT_TRUE(filter.values.is_object());
    }
}

TEST_F(AudioFilterTests, StoresAFilterWithMergedValues) {
    ASSERT_TRUE(mixer.SetFilter("Microphone", "compressor", true, {{"ratio", 6}}).has_value());
    const auto filters = mixer.ListFilters("Microphone");
    ASSERT_TRUE(filters.has_value());
    const auto found = std::find_if(filters->begin(), filters->end(),
                                    [](const Protocol::AudioFilterInfo& info) { return info.kind == "compressor"; });
    ASSERT_NE(found, filters->end());
    EXPECT_TRUE(found->enabled);
    EXPECT_EQ(found->values["ratio"].get<double>(), 6.0);
    EXPECT_EQ(found->values["threshold"].get<double>(), -18.0);

    ASSERT_TRUE(mixer.SetFilter("Microphone", "compressor", false, found->values).has_value());
    const auto after = mixer.ListFilters("Microphone");
    ASSERT_TRUE(after.has_value());
    for (const auto& filter : *after) {
        EXPECT_FALSE(filter.enabled);
    }
}

TEST_F(AudioFilterTests, RejectsUnknownKindsChannelsAndValues) {
    EXPECT_EQ(mixer.SetFilter("Microphone", "echo", true, json::object()).error().code, Protocol::ErrorCode::InvalidPayload);
    EXPECT_EQ(mixer.SetFilter("Microphone", "limiter", true, {{"threshold", 5}}).error().code,
              Protocol::ErrorCode::InvalidPayload);
    EXPECT_EQ(mixer.SetFilter("Ghost", "limiter", true, json::object()).error().code, Protocol::ErrorCode::NotFound);
    EXPECT_EQ(mixer.ListFilters("Ghost").error().code, Protocol::ErrorCode::NotFound);
}

TEST_F(AudioFilterTests, TransitionIsValidatedAndStored) {
    EXPECT_EQ(scenes.GetTransition().kind, "cut");
    ASSERT_TRUE(scenes.SetTransition("fade", 500).has_value());
    EXPECT_EQ(scenes.GetTransition().kind, "fade");
    EXPECT_EQ(scenes.GetTransition().durationMs, 500);
    EXPECT_EQ(scenes.SetTransition("spin", 500).error().code, Protocol::ErrorCode::InvalidPayload);
    EXPECT_EQ(scenes.SetTransition("fade", 10).error().code, Protocol::ErrorCode::InvalidPayload);
    EXPECT_EQ(scenes.SetTransition("fade", 9000).error().code, Protocol::ErrorCode::InvalidPayload);
    EXPECT_EQ(scenes.GetTransition().durationMs, 500);
}
