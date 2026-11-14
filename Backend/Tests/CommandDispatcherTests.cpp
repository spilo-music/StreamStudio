#include <gtest/gtest.h>

#include "StreamStudio/Audio/AudioMixerService.hpp"
#include "StreamStudio/Ipc/CommandDispatcher.hpp"
#include "StreamStudio/Ipc/Handlers/AudioCommandHandler.hpp"
#include "StreamStudio/Ipc/Handlers/SceneCommandHandler.hpp"
#include "StreamStudio/Ipc/Handlers/SystemCommandHandler.hpp"
#include "StreamStudio/Obs/ObsContext.hpp"
#include "StreamStudio/Obs/SimulatedObsGateway.hpp"
#include "StreamStudio/Scenes/SceneManager.hpp"
#include "TestSupport.hpp"

using namespace StreamStudio;

namespace {

class CommandDispatcherTests : public ::testing::Test {
protected:
    CommandDispatcherTests() {
        context = *ObsContext::Create(std::make_unique<SimulatedObsGateway>(), ObsSettings{});
        scenes = std::make_unique<SceneManager>(context->Gateway(), events);
        audio = std::make_unique<AudioMixerService>(context->Gateway(), devices);
        static_cast<void>(dispatcher.Register(std::make_unique<SystemCommandHandler>(false, [this] { shutdownRequested = true; })));
        static_cast<void>(dispatcher.Register(std::make_unique<SceneCommandHandler>(*scenes)));
        static_cast<void>(dispatcher.Register(std::make_unique<AudioCommandHandler>(*audio)));
    }

    nlohmann::json Send(const std::string& command, const nlohmann::json& payload = nlohmann::json::object()) {
        const nlohmann::json request = {
            {"version", 1}, {"id", "t"}, {"type", "request"}, {"command", command}, {"payload", payload}};
        return nlohmann::json::parse(dispatcher.HandleMessage(request.dump()));
    }

    bool shutdownRequested{false};
    RecordingEventSink events;
    FakeAudioDeviceEnumerator devices;
    std::unique_ptr<ObsContext> context;
    std::unique_ptr<SceneManager> scenes;
    std::unique_ptr<AudioMixerService> audio;
    CommandDispatcher dispatcher;
};

}

TEST_F(CommandDispatcherTests, RoutesPingToSystemHandler) {
    const auto response = Send("System.Ping");
    EXPECT_TRUE(response["ok"].get<bool>());
    EXPECT_GT(response["payload"]["serverTimeMs"].get<long long>(), 0);
}

TEST_F(CommandDispatcherTests, ShutdownCommandInvokesCallback) {
    EXPECT_TRUE(Send("System.Shutdown")["ok"].get<bool>());
    EXPECT_TRUE(shutdownRequested);
}

TEST_F(CommandDispatcherTests, ReportsUnknownCommand) {
    const auto response = Send("Nope.Nothing");
    EXPECT_FALSE(response["ok"].get<bool>());
    EXPECT_EQ(response["error"]["code"], "UnknownCommand");
}

TEST_F(CommandDispatcherTests, ReportsMalformedMessageWithEmptyId) {
    const auto response = nlohmann::json::parse(dispatcher.HandleMessage("garbage"));
    EXPECT_FALSE(response["ok"].get<bool>());
    EXPECT_EQ(response["id"], "");
    EXPECT_EQ(response["error"]["code"], "InvalidMessage");
}

TEST_F(CommandDispatcherTests, CreatesAndListsScenes) {
    ASSERT_TRUE(Send("Scene.Create", {{"name", "Gameplay"}})["ok"].get<bool>());
    const auto response = Send("Scene.List");
    ASSERT_TRUE(response["ok"].get<bool>());
    EXPECT_EQ(response["payload"]["scenes"].size(), 2u);
}

TEST_F(CommandDispatcherTests, PublishesSceneListChangedEvent) {
    Send("Scene.Create", {{"name", "Gameplay"}});
    ASSERT_EQ(events.Names().size(), 1u);
    EXPECT_EQ(events.Names().front(), "Scene.ListChanged");
}

TEST_F(CommandDispatcherTests, RejectsDuplicateScene) {
    Send("Scene.Create", {{"name", "Gameplay"}});
    const auto response = Send("Scene.Create", {{"name", "Gameplay"}});
    EXPECT_EQ(response["error"]["code"], "AlreadyExists");
}

TEST_F(CommandDispatcherTests, RenamesAScene) {
    Send("Scene.Create", {{"name", "Gameplay"}});
    ASSERT_TRUE(Send("Scene.Rename", {{"name", "Gameplay"}, {"newName", "Just Chatting"}})["ok"].get<bool>());
    const auto scenes = Send("Scene.List")["payload"]["scenes"];
    bool foundNew = false;
    bool foundOld = false;
    for (const auto& scene : scenes) {
        foundNew = foundNew || scene["name"] == "Just Chatting";
        foundOld = foundOld || scene["name"] == "Gameplay";
    }
    EXPECT_TRUE(foundNew);
    EXPECT_FALSE(foundOld);
}

TEST_F(CommandDispatcherTests, KeepsTheActiveSceneWhenItIsRenamed) {
    Send("Scene.Create", {{"name", "Gameplay"}});
    Send("Scene.Activate", {{"name", "Gameplay"}});
    Send("Scene.Rename", {{"name", "Gameplay"}, {"newName", "Racing"}});
    for (const auto& scene : Send("Scene.List")["payload"]["scenes"]) {
        EXPECT_EQ(scene["isActive"].get<bool>(), scene["name"] == "Racing");
    }
}

TEST_F(CommandDispatcherTests, LeavesNoSceneActiveWhenTheActiveSceneIsRemoved) {
    Send("Scene.Create", {{"name", "Gameplay"}});
    Send("Scene.Activate", {{"name", "Gameplay"}});
    Send("Scene.Remove", {{"name", "Gameplay"}});
    for (const auto& scene : Send("Scene.List")["payload"]["scenes"]) {
        EXPECT_FALSE(scene["isActive"].get<bool>());
    }
}

TEST_F(CommandDispatcherTests, RejectsRenamingToAnExistingScene) {
    Send("Scene.Create", {{"name", "Gameplay"}});
    Send("Scene.Create", {{"name", "Chat"}});
    const auto response = Send("Scene.Rename", {{"name", "Chat"}, {"newName", "Gameplay"}});
    EXPECT_EQ(response["error"]["code"], "AlreadyExists");
}

TEST_F(CommandDispatcherTests, RejectsRenamingAMissingSceneOrToAnEmptyName) {
    EXPECT_EQ(Send("Scene.Rename", {{"name", "Nope"}, {"newName", "Other"}})["error"]["code"], "NotFound");
    Send("Scene.Create", {{"name", "Gameplay"}});
    EXPECT_EQ(Send("Scene.Rename", {{"name", "Gameplay"}, {"newName", ""}})["error"]["code"], "InvalidPayload");
}

TEST_F(CommandDispatcherTests, ListsScenesInCreationOrderByDefault) {
    Send("Scene.Create", {{"name", "Gameplay"}});
    Send("Scene.Create", {{"name", "BRB"}});
    std::vector<std::string> names;
    for (const auto& scene : Send("Scene.List")["payload"]["scenes"]) {
        names.push_back(scene["name"].get<std::string>());
    }
    EXPECT_EQ(names, (std::vector<std::string>{"Main Scene", "Gameplay", "BRB"}));
}

TEST_F(CommandDispatcherTests, ReordersScenes) {
    Send("Scene.Create", {{"name", "Gameplay"}});
    Send("Scene.Create", {{"name", "BRB"}});
    ASSERT_TRUE(
        Send("Scene.SetOrder", {{"names", {"BRB", "Main Scene", "Gameplay"}}})["ok"].get<bool>());
    std::vector<std::string> names;
    for (const auto& scene : Send("Scene.List")["payload"]["scenes"]) {
        names.push_back(scene["name"].get<std::string>());
    }
    EXPECT_EQ(names, (std::vector<std::string>{"BRB", "Main Scene", "Gameplay"}));
}

TEST_F(CommandDispatcherTests, KeepsTheOrderAfterARename) {
    Send("Scene.Create", {{"name", "Gameplay"}});
    Send("Scene.SetOrder", {{"names", {"Gameplay", "Main Scene"}}});
    Send("Scene.Rename", {{"name", "Gameplay"}, {"newName", "Just Chatting"}});
    std::vector<std::string> names;
    for (const auto& scene : Send("Scene.List")["payload"]["scenes"]) {
        names.push_back(scene["name"].get<std::string>());
    }
    EXPECT_EQ(names, (std::vector<std::string>{"Just Chatting", "Main Scene"}));
}

TEST_F(CommandDispatcherTests, PublishesSceneListChangedWhenReordered) {
    Send("Scene.Create", {{"name", "Gameplay"}});
    const std::size_t before = events.Names().size();
    Send("Scene.SetOrder", {{"names", {"Gameplay", "Main Scene"}}});
    const auto names = events.Names();
    ASSERT_EQ(names.size(), before + 1);
    EXPECT_EQ(names.back(), "Scene.ListChanged");
}

TEST_F(CommandDispatcherTests, RejectsAnIncompleteOrDuplicatedOrUnknownOrder) {
    Send("Scene.Create", {{"name", "Gameplay"}});
    EXPECT_EQ(Send("Scene.SetOrder", {{"names", {"Gameplay"}}})["error"]["code"], "InvalidPayload");
    EXPECT_EQ(Send("Scene.SetOrder", {{"names", {"Gameplay", "Gameplay"}}})["error"]["code"],
              "InvalidPayload");
    EXPECT_EQ(Send("Scene.SetOrder", {{"names", {"Gameplay", "Ghost"}}})["error"]["code"], "NotFound");
}

TEST_F(CommandDispatcherTests, RejectsAnOverlyLongSceneName) {
    const std::string tooLong(300, 'a');
    EXPECT_EQ(Send("Scene.Create", {{"name", tooLong}})["error"]["code"], "InvalidPayload");
    Send("Scene.Create", {{"name", "Gameplay"}});
    EXPECT_EQ(Send("Scene.Rename", {{"name", "Gameplay"}, {"newName", tooLong}})["error"]["code"],
              "InvalidPayload");
}

TEST_F(CommandDispatcherTests, RejectsCreatingPastTheMaximumSceneCount) {
    for (int index = 0; index < 199; ++index) {
        ASSERT_TRUE(Send("Scene.Create", {{"name", "Scene " + std::to_string(index)}})["ok"].get<bool>());
    }
    const auto response = Send("Scene.Create", {{"name", "One Too Many"}});
    EXPECT_FALSE(response["ok"].get<bool>());
    EXPECT_EQ(response["error"]["code"], "InvalidPayload");
    EXPECT_EQ(Send("Scene.List")["payload"]["scenes"].size(), 200u);
}

TEST_F(CommandDispatcherTests, RejectsInvalidPayload) {
    const auto response = Send("Scene.Create", {{"wrong", 1}});
    EXPECT_EQ(response["error"]["code"], "InvalidPayload");
}

TEST_F(CommandDispatcherTests, RejectsOutOfRangeVolume) {
    const auto response = Send("Audio.SetVolume", {{"name", "Microphone"}, {"volume", 4.0}});
    EXPECT_EQ(response["error"]["code"], "InvalidPayload");
}

TEST_F(CommandDispatcherTests, AppliesMuteToKnownChannel) {
    ASSERT_TRUE(Send("Audio.SetMuted", {{"name", "Microphone"}, {"muted", true}})["ok"].get<bool>());
    const auto response = Send("Audio.List");
    bool mutedFound = false;
    for (const auto& channel : response["payload"]["channels"]) {
        if (channel["name"] == "Microphone") {
            mutedFound = channel["muted"].get<bool>();
        }
    }
    EXPECT_TRUE(mutedFound);
}

TEST(CommandDispatcherRegistrationTests, RejectsDuplicateCommandRegistration) {
    CommandDispatcher dispatcher;
    ASSERT_TRUE(dispatcher.Register(std::make_unique<SystemCommandHandler>(false, nullptr)).has_value());
    const auto status = dispatcher.Register(std::make_unique<SystemCommandHandler>(true, nullptr));
    ASSERT_FALSE(status.has_value());
    EXPECT_EQ(status.error().code, Protocol::ErrorCode::AlreadyExists);
}
