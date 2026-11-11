#include "StreamStudio/Application/Application.hpp"

#include <chrono>
#include <memory>
#include <string>

#include "StreamStudio/Audio/AudioMixerService.hpp"
#include "StreamStudio/Audio/SceneAudioProfiles.hpp"
#include "StreamStudio/Ipc/Handlers/OutputCommandHandler.hpp"
#include "StreamStudio/Streaming/OutputSettingsService.hpp"
#include "StreamStudio/Collections/SceneCollectionService.hpp"
#include "StreamStudio/Storage/SecureFileStorage.hpp"
#include "StreamStudio/Audio/WindowsAudioDeviceEnumerator.hpp"
#include "StreamStudio/Core/ConsoleInterruptHandler.hpp"
#include "StreamStudio/Core/ConsoleLogSink.hpp"
#include "StreamStudio/Core/FileLogSink.hpp"
#include "StreamStudio/Core/ParentProcessWatcher.hpp"
#include "StreamStudio/Ipc/CommandDispatcher.hpp"
#include "StreamStudio/Ipc/EventPublisher.hpp"
#include "StreamStudio/Ipc/Handlers/AudioCommandHandler.hpp"
#include "StreamStudio/Ipc/Handlers/PreviewCommandHandler.hpp"
#include "StreamStudio/Ipc/Handlers/RecordingCommandHandler.hpp"
#include "StreamStudio/Ipc/Handlers/SceneCommandHandler.hpp"
#include "StreamStudio/Ipc/Handlers/SourceCommandHandler.hpp"
#include "StreamStudio/Ipc/Handlers/StreamCommandHandler.hpp"
#include "StreamStudio/Ipc/Handlers/SystemCommandHandler.hpp"
#include "StreamStudio/Ipc/IpcServer.hpp"
#include "StreamStudio/Ipc/AudioLevelPublisher.hpp"
#include "StreamStudio/Ipc/StatsPublisher.hpp"
#include "StreamStudio/Obs/ObsContext.hpp"
#include "StreamStudio/Obs/ObsGatewayFactory.hpp"
#include "StreamStudio/Ipc/FrameBroadcaster.hpp"
#include "StreamStudio/Ipc/FrameServer.hpp"
#include "StreamStudio/Preview/FrameStreamPreviewService.hpp"
#include "StreamStudio/Scenes/SceneManager.hpp"
#include "StreamStudio/Scenes/SourceManager.hpp"
#include "StreamStudio/Sources/SourcePropertyService.hpp"
#include "StreamStudio/Sources/WindowsSourceChoiceProvider.hpp"
#include "StreamStudio/Streaming/RecordingManager.hpp"
#include "StreamStudio/Streaming/StatsCollector.hpp"
#include "StreamStudio/Streaming/StreamOutputManager.hpp"
#include "StreamStudio/Utilities/WindowsSystemStatsSampler.hpp"

namespace StreamStudio {

Application::Application(Configuration configuration)
    : configuration_(std::move(configuration)), logger_(LogLevel::Info) {
    logger_.AddSink(std::make_unique<ConsoleLogSink>());
    auto fileSink = std::make_unique<FileLogSink>(configuration_.logDirectory / "Backend.log");
    if (fileSink->IsOpen()) {
        logger_.AddSink(std::move(fileSink));
    }
}

void Application::RequestShutdown() {
    shutdownSignal_.Request();
}

int Application::Run() {
    const auto begun = std::chrono::steady_clock::now();
    const auto mark = [this, begun](const char* step) {
        const auto elapsed =
            std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - begun).count();
        logger_.Info("Startup", std::string(step) + " at " + std::to_string(elapsed) + " ms");
    };
    ConsoleInterruptHandler interruptHandler(shutdownSignal_);
    ParentProcessWatcher parentWatcher(configuration_.parentProcessId, [this] {
        logger_.Warning("Application", "parent process exited; shutting down");
        RequestShutdown();
    });

    CommandDispatcher dispatcher;
    IpcServer server(configuration_.port, configuration_.authToken, dispatcher, logger_);
    EventPublisher events(server);
    mark("servers created");

    ObsGatewayFactory gatewayFactory(logger_);
    auto context = ObsContext::Create(gatewayFactory.Create(configuration_.obs), configuration_.obs);
    if (!context) {
        logger_.Error("Application", "obs initialization failed: " + context.error().message);
        return 3;
    }
    IObsGateway& gateway = (*context)->Gateway();
    mark("obs ready");

    SceneAudioProfiles audioProfiles(gateway);
    SceneManager scenes(gateway, events, &audioProfiles);
    WindowsAudioDeviceEnumerator audioDevices;
    mark("audio devices");
    WindowsSourceChoiceProvider sourceChoices;
    mark("source choices");
    SourcePropertyService sourceProperties(gateway, sourceChoices, audioDevices);
    SourceManager sources(gateway, sourceProperties);
    AudioMixerService audio(gateway, audioDevices, &audioProfiles);
    RecordingManager recording(gateway);
    StreamOutputManager stream(gateway, events, logger_, ReconnectPolicy(configuration_.reconnect));
    std::unique_ptr<SecureFileStorage> collectionStorage;
    std::unique_ptr<SceneCollectionService> collections;
    if (!configuration_.dataDirectory.empty()) {
        collectionStorage = std::make_unique<SecureFileStorage>(configuration_.dataDirectory / "Collections",
                                                                "Default.sscollection");
        collections = std::make_unique<SceneCollectionService>(gateway, audioProfiles, *collectionStorage, logger_);
        static_cast<void>(collections->Restore());
        mark("collection restored");
        dispatcher.SetObserver([&collections](std::string_view command) { collections->Observe(command); });
    }
    OutputSettingsService outputSettings(gateway, stream);
    FrameServer frameServer(configuration_.framePort, configuration_.authToken, logger_);
    FrameBroadcaster frames(frameServer);
    FrameStreamPreviewService preview(gateway, frames, logger_, configuration_.parentProcessId);
    mark("preview service");
    WindowsSystemStatsSampler sampler;
    mark("stats sampler");
    StatsCollector collector(gateway, stream, recording, sampler);

    const bool registered =
        dispatcher.Register(std::make_unique<SystemCommandHandler>(gateway.IsRealObs(), [this] { RequestShutdown(); })).has_value() &&
        dispatcher.Register(std::make_unique<SceneCommandHandler>(scenes)).has_value() &&
        dispatcher.Register(std::make_unique<SourceCommandHandler>(sources, sourceProperties)).has_value() &&
        dispatcher.Register(std::make_unique<StreamCommandHandler>(stream)).has_value() &&
        dispatcher.Register(std::make_unique<RecordingCommandHandler>(recording)).has_value() &&
        dispatcher.Register(std::make_unique<AudioCommandHandler>(audio)).has_value() &&
        dispatcher.Register(std::make_unique<PreviewCommandHandler>(preview)).has_value() &&
        dispatcher.Register(std::make_unique<OutputCommandHandler>(outputSettings)).has_value();
    if (!registered) {
        logger_.Error("Application", "command registration failed");
        return 4;
    }

    mark("commands registered");
    if (auto status = server.Start(); !status) {
        logger_.Error("Application", status.error().message);
        return 5;
    }
    if (auto status = frameServer.Start(); !status) {
        logger_.Error("Application", status.error().message);
        return 5;
    }
    StatsPublisher statsPublisher(collector, events, configuration_.statsInterval);
    AudioLevelPublisher levelPublisher(audio, events, std::chrono::milliseconds(50));
    mark("ready");
    logger_.Info("Application", "ready on port " + std::to_string(configuration_.port));

    shutdownSignal_.Wait();

    logger_.Info("Application", "shutting down");
    if (collections) {
        dispatcher.SetObserver(nullptr);
        collections->Stop();
    }
    statsPublisher.Stop();
    levelPublisher.Stop();
    preview.Stop();
    frames.Stop();
    frameServer.Stop();
    server.Stop();
    events.Stop();
    return 0;
}

}
