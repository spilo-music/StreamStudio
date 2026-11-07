#pragma once

#include <thread>

#include <chrono>
#include <map>
#include <mutex>
#include <optional>
#include <set>

#include "StreamStudio/Obs/IObsGateway.hpp"

namespace StreamStudio {

struct SimulatedSource {
    std::string name;
    std::string kind;
    bool visible{true};
    bool locked{false};
    nlohmann::json settings{nlohmann::json::object()};
    double x{0.0};
    double y{0.0};
    double width{1920.0};
    double height{1080.0};
};

class SimulatedObsGateway final : public IObsGateway {
public:
    Status Initialize(const ObsSettings& settings) override;
    void Shutdown() override;
    bool IsRealObs() const override;

    Status CreateScene(const std::string& name) override;
    Status RemoveScene(const std::string& name) override;
    Status ActivateScene(const std::string& name) override;
    std::vector<Protocol::SceneInfo> ListScenes() const override;

    Status AddSource(const std::string& sceneName, const std::string& sourceName,
                     const std::string& kind) override;
    Status RemoveSource(const std::string& sceneName, const std::string& sourceName) override;
    Result<std::vector<Protocol::SourceInfo>> ListSources(const std::string& sceneName) const override;
    Result<nlohmann::json> GetSourceSettings(const std::string& sceneName,
                                             const std::string& sourceName) const override;
    Status UpdateSourceSettings(const std::string& sceneName, const std::string& sourceName,
                                const nlohmann::json& settings) override;
    Result<NativeDefinitions> DescribeKindProperties(const std::string& kind) const override;
    Result<NativeDefinitions> DescribeSourceProperties(const std::string& sceneName,
                                                       const std::string& sourceName) const override;
    Status ReorderSources(const std::string& sceneName, const std::vector<std::string>& topFirst) override;
    Result<Protocol::SourceGetLayoutResponse> GetSceneLayout(const std::string& sceneName) const override;
    Status SetSourceGeometry(const std::string& sceneName, const std::string& sourceName, double x, double y,
                             double width, double height) override;
    Status SetSourceFlags(const std::string& sceneName, const std::string& sourceName, bool visible,
                          bool locked) override;

    Status StartStream(const StreamTarget& target) override;
    Status StopStream() override;
    void SetStreamStopHandler(StreamStopHandler handler) override;
    void SetStreamReconnectHandler(StreamReconnectHandler handler) override;

    Status StartRecording(const std::filesystem::path& path) override;
    Status StopRecording() override;

    std::vector<Protocol::AudioChannelInfo> ListAudioChannels() const override;
    Status SetAudioVolume(const std::string& name, double volume) override;
    Status SetAudioMuted(const std::string& name, bool muted) override;
    Status SetAudioMonitoring(const std::string& name, bool enabled) override;
    Status SetAudioDevice(const std::string& name, const std::string& deviceId) override;
    std::vector<Protocol::AudioLevel> ReadAudioLevels() const override;

    OutputCounters ReadCounters() const override;

    Status ConfigureOutput(const OutputConfiguration& configuration) override;
    Result<Protocol::VideoConfigureResponse> ConfigureVideo(const VideoConfiguration& configuration) override;
    Result<PreviewSize> StartPreviewCapture(int width, int framesPerSecond, PreviewFrameHandler handler) override;
    void StopPreviewCapture() override;

    void SimulateConnectionLoss();
    void SetStartStreamFailure(bool shouldFail);

private:
    using Clock = std::chrono::steady_clock;

    mutable std::mutex mutex_;
    ObsSettings settings_;
    bool initialized_{false};
    Clock::time_point initializedAt_;
    std::map<std::string, std::vector<SimulatedSource>> scenes_;
    std::string activeScene_;
    std::map<std::string, Protocol::AudioChannelInfo> audioChannels_;
    std::optional<StreamTarget> activeStream_;
    Clock::time_point streamStartedAt_;
    bool recording_{false};
    OutputConfiguration outputConfiguration_;
    VideoConfiguration videoConfiguration_;
    bool failStreamStart_{false};
    std::jthread previewThread_;
    StreamStopHandler streamStopHandler_;
    StreamReconnectHandler streamReconnectHandler_;
};

}
