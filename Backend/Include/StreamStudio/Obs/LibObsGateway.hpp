#pragma once

#include <memory>

#include "StreamStudio/Obs/IObsGateway.hpp"

namespace StreamStudio {

class LibObsGateway final : public IObsGateway {
public:
    struct Implementation;

    LibObsGateway();
    ~LibObsGateway() override;

    Status Initialize(const ObsSettings& settings) override;
    void Shutdown() override;
    bool IsRealObs() const override;

    Status CreateScene(const std::string& name) override;
    Status RemoveScene(const std::string& name) override;
    Status RenameScene(const std::string& name, const std::string& newName) override;
    Status ActivateScene(const std::string& name) override;
    std::vector<Protocol::SceneInfo> ListScenes() const override;
    Status ReorderScenes(const std::vector<std::string>& topFirst) override;

    Status AddSource(const std::string& sceneName, const std::string& sourceName,
                     const std::string& kind) override;
    Status RemoveSource(const std::string& sceneName, const std::string& sourceName) override;
    Status RenameSource(const std::string& sceneName, const std::string& sourceName,
                        const std::string& newName) override;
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
    void SetStreamEventHandler(StreamEventHandler handler) override;

    Status StartRecording(const std::filesystem::path& path) override;
    Status StopRecording() override;

    std::vector<Protocol::AudioChannelInfo> ListAudioChannels() const override;
    Status SetAudioVolume(const std::string& name, double volume) override;
    Status SetAudioMuted(const std::string& name, bool muted) override;
    Status SetAudioMonitoring(const std::string& name, bool enabled) override;
    Status SetAudioSyncOffset(const std::string& name, int offsetMs) override;
    Result<std::vector<Protocol::AudioFilterInfo>> ListAudioFilters(const std::string& name) const override;
    Status SetAudioFilter(const std::string& name, const std::string& kind, bool enabled,
                          const nlohmann::json& values) override;
    Status SetTransition(const std::string& kind, int durationMs) override;
    Protocol::SceneGetTransitionResponse GetTransition() const override;
    Status SetAudioDevice(const std::string& name, const std::string& deviceId) override;
    std::vector<Protocol::AudioLevel> ReadAudioLevels() const override;

    OutputCounters ReadCounters() const override;

    Status ConfigureOutput(const OutputConfiguration& configuration) override;
    Result<Protocol::VideoConfigureResponse> ConfigureVideo(const VideoConfiguration& configuration) override;
    Result<PreviewSize> StartPreviewCapture(int width, int framesPerSecond, PreviewFrameHandler handler) override;
    void StopPreviewCapture() override;
    bool SupportsSharedPreview() const override;
    Result<SharedPreviewInfo> StartSharedPreview(unsigned long targetProcessId, SharedFrameHandler handler) override;
    void StopSharedPreview() override;

private:
    std::unique_ptr<Implementation> implementation_;
};

}
