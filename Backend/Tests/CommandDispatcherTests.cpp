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
