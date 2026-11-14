#include <gtest/gtest.h>

#include <algorithm>
#include <cmath>

#include "StreamStudio/Ipc/CommandDispatcher.hpp"
#include "StreamStudio/Ipc/Handlers/SourceCommandHandler.hpp"
#include "StreamStudio/Obs/SimulatedObsGateway.hpp"
#include "StreamStudio/Scenes/SourceManager.hpp"
#include "StreamStudio/Sources/SourcePropertyCatalog.hpp"
#include "StreamStudio/Sources/SourcePropertyService.hpp"
#include "TestSupport.hpp"

using namespace StreamStudio;
using nlohmann::json;

namespace {

SourceChoices TwoMonitorChoices() {
    SourceChoices choices;
    choices.monitors = {SourceChoice{0, "Display 1: 1920x1080 @ 1920,0"},
                        SourceChoice{1, "Display 2: 2560x1440 @ 0,0 (Primary Monitor)"}};
    choices.windows = {SourceChoice{"Notepad:Notepad:notepad.exe", "[notepad.exe]: Notepad"}};
    choices.cameras = {SourceChoice{"USB\\CAM1", "Webcam"}};
    choices.audioInputs = {SourceChoice{"default", "Default"}};
    choices.audioOutputs = {SourceChoice{"default", "Default"}};
    return choices;
}

const Protocol::PropertyDefinition* Find(const std::vector<Protocol::PropertyDefinition>& definitions,
                                         const std::string& key) {
    const auto found = std::find_if(definitions.begin(), definitions.end(),
                                    [&key](const Protocol::PropertyDefinition& candidate) {
                                        return candidate.key == key;
                                    });
    return found == definitions.end() ? nullptr : &*found;
}

}

TEST(SourcePropertyCatalogTests, DisplayCaptureListsEveryDisplayAndDefaultsToPrimary) {
    const SourcePropertyCatalog catalog;
    const auto definitions = catalog.Definitions("monitor_capture", TwoMonitorChoices());

    const auto* monitor = Find(definitions, "monitor");
    ASSERT_NE(monitor, nullptr);
    EXPECT_EQ(monitor->options.size(), 2u);
    EXPECT_EQ(monitor->defaultValue, json(1));
    EXPECT_NE(Find(definitions, "capture_cursor"), nullptr);
    EXPECT_NE(Find(definitions, "method"), nullptr);
}

TEST(SourcePropertyCatalogTests, DisplayCaptureDefaultsToTheModernWgcMethodWhenLibobsDescribesIt) {
    const SourcePropertyCatalog catalog;
    EXPECT_EQ(catalog.NativeDefaultOverrides("monitor_capture").at("method"), json(2));
    EXPECT_TRUE(catalog.NativeDefaultOverrides("window_capture").empty());
}

TEST(SourcePropertyCatalogTests, BrowserSourceStartsAtCanvasSizeAndIsNotStretchedToFit) {
    const SourcePropertyCatalog catalog;
    const auto overrides = catalog.NativeDefaultOverrides("browser_source");
    EXPECT_EQ(overrides.at("width"), json(1920));
    EXPECT_EQ(overrides.at("height"), json(1080));
    const auto definitions = catalog.Definitions("browser_source", TwoMonitorChoices());
    const auto* bounds = Find(definitions, "boundsType");
    ASSERT_NE(bounds, nullptr);
    EXPECT_EQ(bounds->defaultValue, json("None"));
    const auto imageDefinitions = catalog.Definitions("image_source", TwoMonitorChoices());
    const auto* imageBounds = Find(imageDefinitions, "boundsType");
    ASSERT_NE(imageBounds, nullptr);
    EXPECT_EQ(imageBounds->defaultValue, json("ScaleInner"));
}

TEST(SourcePropertyCatalogTests, VisualSourcesGetTransformCropAndBlending) {
    const SourcePropertyCatalog catalog;
    for (const char* kind : {"monitor_capture", "window_capture", "image_source", "text_gdiplus"}) {
        const auto definitions = catalog.Definitions(kind, TwoMonitorChoices());
        EXPECT_NE(Find(definitions, "positionX"), nullptr) << kind;
        EXPECT_NE(Find(definitions, "cropLeft"), nullptr) << kind;
        EXPECT_NE(Find(definitions, "blendMode"), nullptr) << kind;
    }
}

TEST(SourcePropertyCatalogTests, AudioCaptureSourcesHaveNoTransform) {
    const SourcePropertyCatalog catalog;
    const auto definitions = catalog.Definitions("wasapi_input_capture", TwoMonitorChoices());
    EXPECT_NE(Find(definitions, "device_id"), nullptr);
    EXPECT_EQ(Find(definitions, "positionX"), nullptr);
}

TEST(SourcePropertyCatalogTests, EveryKnownKindHasDefinitionsWithDefaults) {
    const SourcePropertyCatalog catalog;
    for (const char* kind :
         {"monitor_capture", "window_capture", "game_capture", "dshow_input", "ffmpeg_source", "image_source",
          "text_gdiplus", "browser_source", "color_source_v3", "wasapi_input_capture", "wasapi_output_capture"}) {
        EXPECT_TRUE(catalog.IsKnownKind(kind)) << kind;
        const auto definitions = catalog.Definitions(kind, TwoMonitorChoices());
        ASSERT_FALSE(definitions.empty()) << kind;
        const auto defaults = SourcePropertyCatalog::Defaults(definitions);
        EXPECT_EQ(defaults.size(), definitions.size()) << kind;
        EXPECT_TRUE(SourcePropertyCatalog::Validate(definitions, defaults).has_value()) << kind;
    }
    EXPECT_FALSE(catalog.IsKnownKind("nonsense"));
}

TEST(SourcePropertyCatalogTests, ValidationRejectsBadValues) {
    const SourcePropertyCatalog catalog;
    const auto definitions = catalog.Definitions("monitor_capture", TwoMonitorChoices());

    EXPECT_TRUE(SourcePropertyCatalog::Validate(definitions, {{"monitor", 0}, {"capture_cursor", false}}).has_value());
    EXPECT_FALSE(SourcePropertyCatalog::Validate(definitions, {{"unknown", 1}}).has_value());
    EXPECT_FALSE(SourcePropertyCatalog::Validate(definitions, {{"monitor", 7}}).has_value());
    EXPECT_FALSE(SourcePropertyCatalog::Validate(definitions, {{"capture_cursor", "yes"}}).has_value());
    EXPECT_FALSE(SourcePropertyCatalog::Validate(definitions, {{"cropLeft", -4}}).has_value());
    EXPECT_FALSE(SourcePropertyCatalog::Validate(definitions, {{"cropLeft", 1.5}}).has_value());
    EXPECT_FALSE(SourcePropertyCatalog::Validate(definitions, {{"scaleX", 0.0}}).has_value());
    EXPECT_FALSE(SourcePropertyCatalog::Validate(definitions, json::array()).has_value());

    const auto text = catalog.Definitions("text_gdiplus", TwoMonitorChoices());
    EXPECT_TRUE(SourcePropertyCatalog::Validate(text, {{"color", "#12ABef"}}).has_value());
    EXPECT_FALSE(SourcePropertyCatalog::Validate(text, {{"color", "red"}}).has_value());
    EXPECT_TRUE(SourcePropertyCatalog::Validate(text, {{"font_face", "Some Custom Font"}}).has_value());
}

namespace {

class SourceServiceTests : public ::testing::Test {
protected:
    SourceServiceTests() : properties(gateway, choices, audioDevices), sources(gateway, properties) {
        EXPECT_TRUE(gateway.Initialize(ObsSettings{}).has_value());
    }

    SimulatedObsGateway gateway;
    FakeSourceChoiceProvider choices;
    FakeAudioDeviceEnumerator audioDevices;
    SourcePropertyService properties;
    SourceManager sources;
};

}

TEST_F(SourceServiceTests, AddingASourceAppliesItsDefaults) {
    ASSERT_TRUE(sources.Add("Main Scene", "Screen", "monitor_capture").has_value());

    const auto described = properties.Describe("Main Scene", "Screen");
    ASSERT_TRUE(described.has_value());
    EXPECT_EQ(described->kind, "monitor_capture");
    EXPECT_EQ(described->values.at("monitor"), json(1));
    EXPECT_EQ(described->values.at("capture_cursor"), json(true));
    EXPECT_EQ(described->values.at("scaleX"), json(100.0));
}

TEST_F(SourceServiceTests, UnknownKindIsRejectedAndNothingIsAdded) {
    const auto status = sources.Add("Main Scene", "Mystery", "nonsense");
    ASSERT_FALSE(status.has_value());
    EXPECT_EQ(status.error().code, Protocol::ErrorCode::InvalidPayload);
    const auto listed = sources.List("Main Scene");
    ASSERT_TRUE(listed.has_value());
    EXPECT_TRUE(listed->empty());
}

TEST_F(SourceServiceTests, RejectsAnOverlyLongSourceName) {
    const std::string tooLong(300, 'a');
    EXPECT_EQ(sources.Add("Main Scene", tooLong, "color_source_v3").error().code,
              Protocol::ErrorCode::InvalidPayload);
    ASSERT_TRUE(sources.Add("Main Scene", "Screen", "color_source_v3").has_value());
    EXPECT_EQ(sources.Rename("Main Scene", "Screen", tooLong).error().code, Protocol::ErrorCode::InvalidPayload);
}

TEST_F(SourceServiceTests, RejectsAddingPastTheMaximumSourcesPerScene) {
    for (int index = 0; index < 500; ++index) {
        ASSERT_TRUE(sources.Add("Main Scene", "Source " + std::to_string(index), "color_source_v3").has_value());
    }
    const auto status = sources.Add("Main Scene", "One Too Many", "color_source_v3");
    ASSERT_FALSE(status.has_value());
    EXPECT_EQ(status.error().code, Protocol::ErrorCode::InvalidPayload);
    EXPECT_EQ(sources.List("Main Scene")->size(), 500u);
}

TEST_F(SourceServiceTests, NewestSourceIsListedFirst) {
    ASSERT_TRUE(sources.Add("Main Scene", "First", "color_source_v3").has_value());
    ASSERT_TRUE(sources.Add("Main Scene", "Second", "image_source").has_value());
    const auto listed = sources.List("Main Scene");
    ASSERT_TRUE(listed.has_value());
    ASSERT_EQ(listed->size(), 2u);
    EXPECT_EQ(listed->front().name, "Second");
    EXPECT_EQ(listed->front().kind, "image_source");
}

TEST_F(SourceServiceTests, AppliedPropertiesAreStoredAndMerged) {
    ASSERT_TRUE(sources.Add("Main Scene", "Screen", "monitor_capture").has_value());

    const auto applied = properties.Apply("Main Scene", "Screen", {{"monitor", 0}, {"cropTop", 12}});
    ASSERT_TRUE(applied.has_value());
    EXPECT_EQ(applied->values.at("monitor"), json(0));
    EXPECT_EQ(applied->values.at("cropTop"), json(12));
    EXPECT_EQ(applied->values.at("capture_cursor"), json(true));
}

TEST_F(SourceServiceTests, InvalidPropertiesLeaveTheSourceUntouched) {
    ASSERT_TRUE(sources.Add("Main Scene", "Screen", "monitor_capture").has_value());

    const auto applied = properties.Apply("Main Scene", "Screen", {{"monitor", 0}, {"cropTop", -1}});
    ASSERT_FALSE(applied.has_value());
    EXPECT_EQ(applied.error().code, Protocol::ErrorCode::InvalidPayload);
    EXPECT_EQ(properties.Describe("Main Scene", "Screen")->values.at("monitor"), json(1));
}

TEST_F(SourceServiceTests, FlagsAreStoredPerSource) {
    ASSERT_TRUE(sources.Add("Main Scene", "Screen", "monitor_capture").has_value());
    ASSERT_TRUE(sources.SetFlags("Main Scene", "Screen", false, true).has_value());
    const auto listed = sources.List("Main Scene");
    ASSERT_TRUE(listed.has_value());
    EXPECT_FALSE(listed->front().visible);
    EXPECT_TRUE(listed->front().locked);
}

TEST_F(SourceServiceTests, GeometryIsStoredAndReportedInTheLayout) {
    ASSERT_TRUE(sources.Add("Main Scene", "Screen", "monitor_capture").has_value());
    ASSERT_TRUE(sources.SetGeometry("Main Scene", "Screen", 100.0, 50.0, 640.0, 360.0).has_value());
    const auto layout = sources.Layout("Main Scene");
    ASSERT_TRUE(layout.has_value());
    EXPECT_EQ(layout->canvasWidth, 1920);
    ASSERT_EQ(layout->items.size(), 1u);
    EXPECT_EQ(layout->items.front().name, "Screen");
    EXPECT_EQ(layout->items.front().x, 100.0);
    EXPECT_EQ(layout->items.front().height, 360.0);
}

TEST_F(SourceServiceTests, GeometryRejectsInvalidValuesAndUnknownTargets) {
    ASSERT_TRUE(sources.Add("Main Scene", "Screen", "monitor_capture").has_value());
    EXPECT_EQ(sources.SetGeometry("Main Scene", "Screen", 0.0, 0.0, 0.0, 10.0).error().code,
              Protocol::ErrorCode::InvalidPayload);
    EXPECT_EQ(sources.SetGeometry("Main Scene", "Screen", std::nan(""), 0.0, 10.0, 10.0).error().code,
              Protocol::ErrorCode::InvalidPayload);
    EXPECT_EQ(sources.SetGeometry("Main Scene", "Ghost", 0.0, 0.0, 10.0, 10.0).error().code,
              Protocol::ErrorCode::NotFound);
    EXPECT_EQ(sources.Layout("No Scene").error().code, Protocol::ErrorCode::NotFound);
}

TEST_F(SourceServiceTests, ASceneCanBeNestedInAnotherScene) {
    ASSERT_TRUE(gateway.CreateScene("Intro").has_value());
    ASSERT_TRUE(sources.Add("Main Scene", "Intro", "scene").has_value());

    const auto listed = sources.List("Main Scene");
    ASSERT_TRUE(listed.has_value());
    ASSERT_EQ(listed->size(), 1u);
    EXPECT_EQ(listed->front().name, "Intro");
    EXPECT_EQ(listed->front().kind, "scene");
    EXPECT_TRUE(properties.Describe("Main Scene", "Intro")->values.contains("positionX"));
}

TEST_F(SourceServiceTests, NestingRejectsMissingDuplicateAndCircularScenes) {
    ASSERT_TRUE(gateway.CreateScene("Intro").has_value());
    ASSERT_TRUE(gateway.CreateScene("Outro").has_value());

    EXPECT_EQ(sources.Add("Main Scene", "Ghost", "scene").error().code, Protocol::ErrorCode::NotFound);
    EXPECT_EQ(sources.Add("Main Scene", "Main Scene", "scene").error().code, Protocol::ErrorCode::InvalidPayload);

    ASSERT_TRUE(sources.Add("Main Scene", "Intro", "scene").has_value());
    EXPECT_EQ(sources.Add("Main Scene", "Intro", "scene").error().code, Protocol::ErrorCode::AlreadyExists);

    ASSERT_TRUE(sources.Add("Intro", "Outro", "scene").has_value());
    EXPECT_EQ(sources.Add("Outro", "Main Scene", "scene").error().code, Protocol::ErrorCode::InvalidPayload);
    EXPECT_EQ(sources.Add("Outro", "Intro", "scene").error().code, Protocol::ErrorCode::InvalidPayload);
    EXPECT_TRUE(sources.List("Outro")->empty());
}

TEST_F(SourceServiceTests, RemovingASceneRemovesItsNestedReferences) {
    ASSERT_TRUE(gateway.CreateScene("Intro").has_value());
    ASSERT_TRUE(sources.Add("Main Scene", "Intro", "scene").has_value());
    ASSERT_TRUE(sources.Add("Main Scene", "Label", "text_gdiplus").has_value());

    ASSERT_TRUE(gateway.RemoveScene("Intro").has_value());

    const auto listed = sources.List("Main Scene");
    ASSERT_TRUE(listed.has_value());
    ASSERT_EQ(listed->size(), 1u);
    EXPECT_EQ(listed->front().name, "Label");
}

TEST_F(SourceServiceTests, TheSameSourceNameCanBeUsedInDifferentScenes) {
    ASSERT_TRUE(gateway.CreateScene("Other").has_value());
    ASSERT_TRUE(sources.Add("Main Scene", "Backdrop", "color_source_v3").has_value());
    ASSERT_TRUE(sources.Add("Other", "Backdrop", "color_source_v3").has_value());
    ASSERT_TRUE(properties.Apply("Other", "Backdrop", {{"positionX", 40.0}}).has_value());

    EXPECT_EQ(sources.List("Main Scene")->front().name, "Backdrop");
    EXPECT_EQ(sources.List("Other")->front().name, "Backdrop");
    EXPECT_EQ(properties.Describe("Other", "Backdrop")->values.at("positionX"), json(40.0));
    EXPECT_EQ(properties.Describe("Main Scene", "Backdrop")->values.at("positionX"), json(960.0));
}

TEST_F(SourceServiceTests, SourcesCanBeRenamed) {
    ASSERT_TRUE(sources.Add("Main Scene", "Screen", "monitor_capture").has_value());
    ASSERT_TRUE(sources.SetGeometry("Main Scene", "Screen", 100.0, 50.0, 640.0, 360.0).has_value());

    ASSERT_TRUE(sources.Rename("Main Scene", "Screen", "Display").has_value());

    const auto listed = sources.List("Main Scene");
    ASSERT_TRUE(listed.has_value());
    EXPECT_EQ(listed->front().name, "Display");
    const auto layout = sources.Layout("Main Scene");
    ASSERT_TRUE(layout.has_value());
    EXPECT_EQ(layout->items.front().name, "Display");
    EXPECT_EQ(layout->items.front().x, 100.0);
}

TEST_F(SourceServiceTests, RenamingToItsOwnNameIsANoOp) {
    ASSERT_TRUE(sources.Add("Main Scene", "Screen", "monitor_capture").has_value());
    ASSERT_TRUE(sources.Rename("Main Scene", "Screen", "Screen").has_value());
    EXPECT_EQ(sources.List("Main Scene")->front().name, "Screen");
}

TEST_F(SourceServiceTests, RenamingDoesNotAffectTheSameNameInAnotherScene) {
    ASSERT_TRUE(gateway.CreateScene("Other").has_value());
    ASSERT_TRUE(sources.Add("Main Scene", "Backdrop", "color_source_v3").has_value());
    ASSERT_TRUE(sources.Add("Other", "Backdrop", "color_source_v3").has_value());

    ASSERT_TRUE(sources.Rename("Main Scene", "Backdrop", "Backdrop 2").has_value());

    EXPECT_EQ(sources.List("Main Scene")->front().name, "Backdrop 2");
    EXPECT_EQ(sources.List("Other")->front().name, "Backdrop");
}

TEST_F(SourceServiceTests, RenameRejectsMissingDuplicateAndEmptyNames) {
    ASSERT_TRUE(sources.Add("Main Scene", "Screen", "monitor_capture").has_value());
    ASSERT_TRUE(sources.Add("Main Scene", "Label", "text_gdiplus").has_value());

    EXPECT_EQ(sources.Rename("Main Scene", "Ghost", "Whatever").error().code, Protocol::ErrorCode::NotFound);
    EXPECT_EQ(sources.Rename("No Scene", "Screen", "Whatever").error().code, Protocol::ErrorCode::NotFound);
    EXPECT_EQ(sources.Rename("Main Scene", "Screen", "Label").error().code, Protocol::ErrorCode::AlreadyExists);
    EXPECT_EQ(sources.Rename("Main Scene", "Screen", "").error().code, Protocol::ErrorCode::InvalidPayload);
    EXPECT_EQ(sources.List("Main Scene")->size(), 2u);
}

TEST_F(SourceServiceTests, UnknownSourceAndSceneAreNotFound) {
    EXPECT_EQ(properties.Describe("Main Scene", "Ghost").error().code, Protocol::ErrorCode::NotFound);
    EXPECT_EQ(sources.List("No Scene").error().code, Protocol::ErrorCode::NotFound);
}

TEST_F(SourceServiceTests, CommandsRoundTripThroughTheDispatcher) {
    CommandDispatcher dispatcher;
    ASSERT_TRUE(dispatcher.Register(std::make_unique<SourceCommandHandler>(sources, properties)).has_value());
    const auto send = [&dispatcher](const std::string& command, const json& payload) {
        const json request = {{"version", 1}, {"id", "t"}, {"type", "request"}, {"command", command}, {"payload", payload}};
        return json::parse(dispatcher.HandleMessage(request.dump()));
    };

    EXPECT_TRUE(send("Source.Add", {{"sceneName", "Main Scene"}, {"sourceName", "Screen"}, {"kind", "monitor_capture"}})["ok"]
                    .get<bool>());
    const auto details = send("Source.GetProperties", {{"sceneName", "Main Scene"}, {"sourceName", "Screen"}});
    ASSERT_TRUE(details["ok"].get<bool>());
    EXPECT_EQ(details["payload"]["kind"], "monitor_capture");
    EXPECT_GT(details["payload"]["definitions"].size(), 5u);

    const auto rejected = send("Source.SetProperties", {{"sceneName", "Main Scene"},
                                                         {"sourceName", "Screen"},
                                                         {"values", {{"monitor", 99}}}});
    EXPECT_FALSE(rejected["ok"].get<bool>());
    EXPECT_EQ(rejected["error"]["code"], "InvalidPayload");

    EXPECT_TRUE(send("Source.SetFlags", {{"sceneName", "Main Scene"},
                                         {"sourceName", "Screen"},
                                         {"visible", false},
                                         {"locked", false}})["ok"]
                    .get<bool>());
    const auto listed = send("Source.List", {{"sceneName", "Main Scene"}});
    EXPECT_FALSE(listed["payload"]["sources"][0]["visible"].get<bool>());

    EXPECT_TRUE(
        send("Source.Rename", {{"sceneName", "Main Scene"}, {"sourceName", "Screen"}, {"newName", "Display"}})["ok"]
            .get<bool>());
    const auto renamed = send("Source.List", {{"sceneName", "Main Scene"}});
    EXPECT_EQ(renamed["payload"]["sources"][0]["name"], "Display");
}
