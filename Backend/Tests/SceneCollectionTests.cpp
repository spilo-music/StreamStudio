#include <gtest/gtest.h>

#include <filesystem>
#include <fstream>
#include <iterator>
#include <memory>

#include "StreamStudio/Audio/AudioMixerService.hpp"
#include "StreamStudio/Audio/SceneAudioProfiles.hpp"
#include "StreamStudio/Collections/SceneCollectionService.hpp"
#include "StreamStudio/Obs/SimulatedObsGateway.hpp"
#include "StreamStudio/Scenes/SceneManager.hpp"
#include "StreamStudio/Scenes/SourceManager.hpp"
#include "StreamStudio/Sources/SourcePropertyService.hpp"
#include "StreamStudio/Storage/SecureFileStorage.hpp"
#include "TestSupport.hpp"

using namespace StreamStudio;
using json = nlohmann::json;

namespace {

class MemoryStorage final : public ICollectionStorage {
public:
    Result<std::optional<std::string>> Read() override { return contents; }
    Status Write(const std::string& value) override {
        ++writes;
        contents = value;
        return {};
    }
    Status Erase() override {
        contents.reset();
        return {};
    }

    std::optional<std::string> contents;
    int writes{0};
};

struct Session {
    explicit Session(ICollectionStorage& storage)
        : profiles(gateway),
          scenes(gateway, events, &profiles),
          mixer(gateway, devices, &profiles),
          properties(gateway, choices, devices),
          sources(gateway, properties),
          logger(std::make_unique<Logger>(LogLevel::Error)),
          collections(gateway, profiles, storage, *logger, std::chrono::milliseconds(50)) {
        EXPECT_TRUE(gateway.Initialize(ObsSettings{}).has_value());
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
    std::unique_ptr<Logger> logger;
    SceneCollectionService collections;
};

std::filesystem::path TemporaryDirectory(const std::string& name) {
    const auto path = std::filesystem::temp_directory_path() / ("StreamStudioTests-" + name);
    std::filesystem::remove_all(path);
    return path;
}

}

TEST(SceneCollectionTests, RestoresNestedScenesRegardlessOfOrder) {
    MemoryStorage storage;
    {
        Session first(storage);
        ASSERT_TRUE(first.scenes.Create("Zeta").has_value());
        ASSERT_TRUE(first.sources.Add("Main Scene", "Zeta", "scene").has_value());
        ASSERT_TRUE(first.collections.SaveNow().has_value());
    }

    Session second(storage);
    ASSERT_TRUE(second.collections.Restore().has_value());
    const auto main = second.sources.List("Main Scene");
    ASSERT_TRUE(main.has_value());
    ASSERT_EQ(main->size(), 1u);
    EXPECT_EQ(main->front().name, "Zeta");
    EXPECT_EQ(main->front().kind, "scene");
}

TEST(SceneCollectionTests, RestoresAudioSyncOffsets) {
    MemoryStorage storage;
    {
        Session first(storage);
        ASSERT_TRUE(first.mixer.SetSyncOffset("Microphone", 120).has_value());
        ASSERT_TRUE(first.collections.SaveNow().has_value());
    }
    Session second(storage);
    ASSERT_TRUE(second.collections.Restore().has_value());
    for (const auto& channel : second.mixer.List()) {
        EXPECT_EQ(channel.syncOffsetMs, channel.name == "Microphone" ? 120 : 0);
    }
}

TEST(SceneCollectionTests, RoundTripsScenesSourcesOrderAndAudio) {
    MemoryStorage storage;
    {
        Session first(storage);
        ASSERT_TRUE(first.scenes.Create("Scene 2").has_value());
        ASSERT_TRUE(first.sources.Add("Main Scene", "Label", "text_gdiplus").has_value());
        ASSERT_TRUE(first.sources.Add("Main Scene", "Backdrop", "color_source_v3").has_value());
        ASSERT_TRUE(first.properties.Apply("Main Scene", "Label", {{"positionX", 123.0}, {"text", "Hi there"}}).has_value());
        ASSERT_TRUE(first.sources.SetFlags("Main Scene", "Backdrop", false, true).has_value());
        ASSERT_TRUE(first.sources.Add("Scene 2", "Other", "color_source_v3").has_value());
        ASSERT_TRUE(first.mixer.SetVolume("Microphone", 0.75).has_value());
        ASSERT_TRUE(first.scenes.Activate("Scene 2").has_value());
        ASSERT_TRUE(first.mixer.SetVolume("Microphone", 0.25).has_value());
        ASSERT_TRUE(first.collections.SaveNow().has_value());
    }
    ASSERT_TRUE(storage.contents.has_value());

    Session second(storage);
    ASSERT_TRUE(second.collections.Restore().has_value());

    std::vector<std::string> sceneNames;
    std::string active;
    for (const auto& scene : second.gateway.ListScenes()) {
        sceneNames.push_back(scene.name);
        if (scene.isActive) {
            active = scene.name;
        }
    }
    EXPECT_EQ(sceneNames.size(), 2u);
    EXPECT_EQ(active, "Scene 2");

    const auto main = second.sources.List("Main Scene");
    ASSERT_TRUE(main.has_value());
    ASSERT_EQ(main->size(), 2u);
    EXPECT_EQ((*main)[0].name, "Backdrop");
    EXPECT_FALSE((*main)[0].visible);
    EXPECT_TRUE((*main)[0].locked);
    EXPECT_EQ((*main)[1].name, "Label");

    const auto label = second.properties.Describe("Main Scene", "Label");
    ASSERT_TRUE(label.has_value());
    EXPECT_EQ(label->values.at("positionX"), json(123.0));
    EXPECT_EQ(label->values.at("text"), json("Hi there"));

    for (const auto& channel : second.mixer.List()) {
        if (channel.name == "Microphone") {
            EXPECT_DOUBLE_EQ(channel.volume, 0.25);
        }
    }
    ASSERT_TRUE(second.scenes.Activate("Main Scene").has_value());
    for (const auto& channel : second.mixer.List()) {
        if (channel.name == "Microphone") {
            EXPECT_DOUBLE_EQ(channel.volume, 0.75);
        }
    }
}

TEST(SceneCollectionTests, DefaultSceneIsReplacedByTheSavedOnes) {
    MemoryStorage storage;
    {
        Session first(storage);
        ASSERT_TRUE(first.scenes.Create("Gaming").has_value());
        ASSERT_TRUE(first.scenes.Activate("Gaming").has_value());
        ASSERT_TRUE(first.scenes.Remove("Main Scene").has_value());
        ASSERT_TRUE(first.collections.SaveNow().has_value());
    }
    Session second(storage);
    ASSERT_TRUE(second.collections.Restore().has_value());
    const auto scenes = second.gateway.ListScenes();
    ASSERT_EQ(scenes.size(), 1u);
    EXPECT_EQ(scenes.front().name, "Gaming");
}

TEST(SceneCollectionTests, UnreadableOrMalformedContentIsIgnored) {
    for (const std::string content :
         {std::string("not json"), std::string("{}"), std::string(R"({"version":2,"scenes":[]})"),
          std::string(R"({"version":1,"scenes":[{"name":"","sources":[]}]})"),
          std::string(R"({"version":1,"scenes":[{"name":"A","sources":[{"name":"x","kind":5}]}]})"),
          std::string(R"({"version":"one","scenes":[{"name":"A","sources":[]}]})")}) {
        MemoryStorage storage;
        storage.contents = content;
        Session session(storage);
        EXPECT_TRUE(session.collections.Restore().has_value());
        const auto scenes = session.gateway.ListScenes();
        ASSERT_EQ(scenes.size(), 1u);
        EXPECT_EQ(scenes.front().name, "Main Scene");
    }
}

TEST(SceneCollectionTests, ValidationRejectsDuplicatesAndOversizedNames) {
    EXPECT_TRUE(SceneCollectionService::Validate(
                    json::parse(R"({"version":1,"scenes":[{"name":"A","sources":[]},{"name":"A","sources":[]}]})"))
                    .is_null());
    json big = {{"version", 1}, {"scenes", json::array({{{"name", std::string(300, 'x')}, {"sources", json::array()}}})}};
    EXPECT_TRUE(SceneCollectionService::Validate(big).is_null());
    json ok = {{"version", 1}, {"scenes", json::array({{{"name", "A"}, {"sources", json::array()}}})}};
    EXPECT_FALSE(SceneCollectionService::Validate(ok).is_null());
}

TEST(SceneCollectionTests, OnlyMutatingCommandsTriggerAnAutosave) {
    MemoryStorage storage;
    Session session(storage);
    session.collections.Observe("Source.List");
    session.collections.Observe("Audio.List");
    std::this_thread::sleep_for(std::chrono::milliseconds(250));
    EXPECT_EQ(storage.writes, 0);

    session.collections.Observe("Source.Add");
    session.collections.Observe("Source.SetGeometry");
    std::this_thread::sleep_for(std::chrono::milliseconds(400));
    EXPECT_EQ(storage.writes, 1);
}

TEST(SceneCollectionTests, PendingChangesAreSavedWhenStopping) {
    MemoryStorage storage;
    Session session(storage);
    session.collections.Observe("Scene.Create");
    session.collections.Stop();
    EXPECT_EQ(storage.writes, 1);
}

TEST(SecureFileStorageTests, ContentsAreEncryptedOnDisk) {
    const auto directory = TemporaryDirectory("secure");
    SecureFileStorage storage(directory, "test.sscollection");
    const std::string secret = R"({"url":"https://overlay.example/SECRET-MARKER-12345"})";
    ASSERT_TRUE(storage.Write(secret).has_value());

    std::string raw;
    {
        std::ifstream stream(directory / "test.sscollection", std::ios::binary);
        raw.assign((std::istreambuf_iterator<char>(stream)), std::istreambuf_iterator<char>());
    }
    EXPECT_FALSE(raw.empty());
    EXPECT_EQ(raw.find("SECRET-MARKER"), std::string::npos);
    EXPECT_EQ(raw.find("overlay"), std::string::npos);

    const auto read = storage.Read();
    ASSERT_TRUE(read.has_value());
    ASSERT_TRUE(read->has_value());
    EXPECT_EQ(**read, secret);
    std::filesystem::remove_all(directory);
}

TEST(SecureFileStorageTests, TamperedFilesAreRejectedAndTheBackupIsUsed) {
    const auto directory = TemporaryDirectory("tamper");
    SecureFileStorage storage(directory, "test.sscollection");
    ASSERT_TRUE(storage.Write("first").has_value());
    ASSERT_TRUE(storage.Write("second").has_value());
    {
        std::fstream stream(directory / "test.sscollection", std::ios::in | std::ios::out | std::ios::binary);
        stream.seekp(-3, std::ios::end);
        stream.put('\x42');
    }
    const auto read = storage.Read();
    ASSERT_TRUE(read.has_value());
    ASSERT_TRUE(read->has_value());
    EXPECT_EQ(**read, "first");

    std::filesystem::remove(directory / "test.sscollection.bak");
    EXPECT_FALSE(storage.Read().has_value());
    std::filesystem::remove_all(directory);
}

TEST(SecureFileStorageTests, MissingFilesAreNotAnError) {
    const auto directory = TemporaryDirectory("missing");
    SecureFileStorage storage(directory, "test.sscollection");
    const auto read = storage.Read();
    ASSERT_TRUE(read.has_value());
    EXPECT_FALSE(read->has_value());
}

TEST(SecureFileStorageTests, FallsBackToTheBackupWhenThePrimaryIsMissing) {
    const auto directory = TemporaryDirectory("missing-primary");
    SecureFileStorage storage(directory, "test.sscollection");
    ASSERT_TRUE(storage.Write("first").has_value());
    ASSERT_TRUE(storage.Write("second").has_value());
    ASSERT_TRUE(std::filesystem::exists(directory / "test.sscollection.bak"));

    std::filesystem::remove(directory / "test.sscollection");
    ASSERT_FALSE(std::filesystem::exists(directory / "test.sscollection"));

    const auto read = storage.Read();
    ASSERT_TRUE(read.has_value());
    ASSERT_TRUE(read->has_value());
    EXPECT_EQ(**read, "first");
    std::filesystem::remove_all(directory);
}

TEST(SecureFileStorageTests, ForeignFilesAreRejected) {
    const auto directory = TemporaryDirectory("foreign");
    std::filesystem::create_directories(directory);
    {
        std::ofstream stream(directory / "test.sscollection", std::ios::binary);
        stream << "plain text that is not a collection";
    }
    SecureFileStorage storage(directory, "test.sscollection");
    EXPECT_FALSE(storage.Read().has_value());
    std::filesystem::remove_all(directory);
}

TEST(SceneCollectionTests, LegacyCollectionsDoNotRestoreThePlaybackDevice) {
    MemoryStorage storage;
    storage.contents = R"({
        "version": 1,
        "activeScene": "Main Scene",
        "scenes": [{"name": "Main Scene", "sources": []}],
        "audioDevices": {"Desktop Audio": "monitor-hdmi", "Microphone": "mic-usb"}
    })";
    Session session(storage);
    ASSERT_TRUE(session.collections.Restore().has_value());
    for (const auto& channel : session.mixer.List()) {
        if (channel.name == "Desktop Audio") {
            EXPECT_EQ(channel.deviceId, "default");
        } else if (channel.name == "Microphone") {
            EXPECT_EQ(channel.deviceId, "mic-usb");
        }
    }
}

TEST(SceneCollectionTests, CurrentCollectionsRestoreThePlaybackDevice) {
    MemoryStorage storage;
    {
        Session first(storage);
        ASSERT_TRUE(first.mixer.SetDevice("Desktop Audio", "speakers").has_value());
        ASSERT_TRUE(first.collections.SaveNow().has_value());
    }
    Session second(storage);
    ASSERT_TRUE(second.collections.Restore().has_value());
    for (const auto& channel : second.mixer.List()) {
        if (channel.name == "Desktop Audio") {
            EXPECT_EQ(channel.deviceId, "speakers");
        }
    }
}

TEST(SceneCollectionTests, RestoresAudioFiltersAndTheTransition) {
    MemoryStorage storage;
    {
        Session first(storage);
        ASSERT_TRUE(first.mixer.SetFilter("Microphone", "noise_gate", true, {{"open_threshold", -20}}).has_value());
        ASSERT_TRUE(first.scenes.SetTransition("slide", 700).has_value());
        ASSERT_TRUE(first.collections.SaveNow().has_value());
    }
    Session second(storage);
    ASSERT_TRUE(second.collections.Restore().has_value());
    const auto filters = second.mixer.ListFilters("Microphone");
    ASSERT_TRUE(filters.has_value());
    const auto gate = std::find_if(filters->begin(), filters->end(),
                                   [](const Protocol::AudioFilterInfo& info) { return info.kind == "noise_gate"; });
    ASSERT_NE(gate, filters->end());
    EXPECT_TRUE(gate->enabled);
    EXPECT_EQ(gate->values["open_threshold"].get<double>(), -20.0);
    EXPECT_EQ(second.scenes.GetTransition().kind, "slide");
    EXPECT_EQ(second.scenes.GetTransition().durationMs, 700);
}
