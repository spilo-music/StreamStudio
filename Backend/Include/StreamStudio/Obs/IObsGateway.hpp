#pragma once

#include <cstddef>
#include <cstdint>
#include <filesystem>
#include <functional>
#include <optional>
#include <string>
#include <vector>

#include "StreamStudio/Core/Configuration.hpp"
#include "StreamStudio/Core/Error.hpp"
#include "StreamStudio/Obs/SharedTexturePreview.hpp"

namespace StreamStudio {

struct StreamDestinationTarget {
    std::string id;
    Protocol::StreamProtocol protocol{Protocol::StreamProtocol::Rtmp};
    std::string url;
    std::string key;
};

struct StreamTarget {
    Protocol::StreamProtocol protocol{Protocol::StreamProtocol::Rtmp};
    std::string url;
    std::string key;
    int bitrateKbps{6000};
    std::vector<StreamDestinationTarget> destinations;
};

struct OutputCounters {
    double framesPerSecond{0.0};
    std::uint64_t totalFrames{0};
    std::uint64_t droppedFrames{0};
    std::uint64_t laggedFrames{0};
    std::uint64_t networkDroppedFrames{0};
    double congestion{0.0};
    std::uint64_t streamedBytes{0};
};

enum class StreamEventKind { Started, Reconnecting, Reconnected, Stopped };

struct StreamDestinationEvent {
    std::string destination;
    StreamEventKind kind{StreamEventKind::Stopped};
    bool requested{false};
    bool retriesExhausted{false};
    std::string reason;
};

enum class PreviewFrameKind { RawRgba, H264, SharedSignal };

struct PreviewFrame {
    PreviewFrameKind kind{PreviewFrameKind::RawRgba};
    int width{0};
    int height{0};
    std::size_t stride{0};
    const std::uint8_t* data{nullptr};
    std::size_t size{0};
    bool keyframe{false};
    std::int64_t timestampUs{0};
};

struct PreviewSize {
    int width{0};
    int height{0};
};

struct OutputConfiguration {
    Protocol::VideoEncoder encoder{Protocol::VideoEncoder::Auto};
    int audioBitrateKbps{160};
    int keyframeSeconds{2};
    std::string recordingFormat{"mkv"};
    int recordingBitrateKbps{8000};
    int recordingQp{0};
    bool reconnectEnabled{true};
    int reconnectDelaySeconds{2};
    int reconnectMaxAttempts{25};
};

struct VideoConfiguration {
    int baseWidth{1920};
    int baseHeight{1080};
    int outputWidth{1920};
    int outputHeight{1080};
    int fps{60};
    Protocol::ScaleFilter downscaleFilter{Protocol::ScaleFilter::Bicubic};
};

using PreviewFrameHandler = std::function<void(const PreviewFrame&)>;

using StreamEventHandler = std::function<void(const StreamDestinationEvent&)>;

class IObsGateway {
public:
    virtual ~IObsGateway() = default;

    virtual Status Initialize(const ObsSettings& settings) = 0;
    virtual void Shutdown() = 0;
    virtual bool IsRealObs() const = 0;

    virtual Status CreateScene(const std::string& name) = 0;
    virtual Status RemoveScene(const std::string& name) = 0;
    virtual Status RenameScene(const std::string& name, const std::string& newName) = 0;
    virtual Status ActivateScene(const std::string& name) = 0;
    virtual Status SetTransition(const std::string& kind, int durationMs) = 0;
    virtual Protocol::SceneGetTransitionResponse GetTransition() const = 0;
    virtual std::vector<Protocol::SceneInfo> ListScenes() const = 0;
    virtual Status ReorderScenes(const std::vector<std::string>& topFirst) = 0;

    virtual Status AddSource(const std::string& sceneName, const std::string& sourceName,
                             const std::string& kind) = 0;
    virtual Status RemoveSource(const std::string& sceneName, const std::string& sourceName) = 0;
    virtual Status RenameSource(const std::string& sceneName, const std::string& sourceName,
                                const std::string& newName) = 0;
    virtual Result<std::vector<Protocol::SourceInfo>> ListSources(const std::string& sceneName) const = 0;
    virtual Result<nlohmann::json> GetSourceSettings(const std::string& sceneName,
                                                     const std::string& sourceName) const = 0;
    virtual Status UpdateSourceSettings(const std::string& sceneName, const std::string& sourceName,
                                        const nlohmann::json& settings) = 0;
    using NativeDefinitions = std::optional<std::vector<Protocol::PropertyDefinition>>;
    virtual Result<NativeDefinitions> DescribeKindProperties(const std::string& kind) const = 0;
    virtual Result<NativeDefinitions> DescribeSourceProperties(const std::string& sceneName,
                                                               const std::string& sourceName) const = 0;
    virtual Status SetSourceFlags(const std::string& sceneName, const std::string& sourceName, bool visible,
                                  bool locked) = 0;
    virtual Status ReorderSources(const std::string& sceneName, const std::vector<std::string>& topFirst) = 0;
    virtual Result<Protocol::SourceGetLayoutResponse> GetSceneLayout(const std::string& sceneName) const = 0;
    virtual Status SetSourceGeometry(const std::string& sceneName, const std::string& sourceName, double x, double y,
                                     double width, double height) = 0;

    virtual Status StartStream(const StreamTarget& target) = 0;
    virtual Status StopStream() = 0;
    virtual void SetStreamEventHandler(StreamEventHandler handler) = 0;

    virtual Status StartRecording(const std::filesystem::path& path) = 0;
    virtual Status StopRecording() = 0;

    virtual std::vector<Protocol::AudioChannelInfo> ListAudioChannels() const = 0;
    virtual Status SetAudioVolume(const std::string& name, double volume) = 0;
    virtual Status SetAudioMuted(const std::string& name, bool muted) = 0;
    virtual Status SetAudioMonitoring(const std::string& name, bool enabled) = 0;
    virtual Status SetAudioSyncOffset(const std::string& name, int offsetMs) = 0;
    virtual Status SetAudioDevice(const std::string& name, const std::string& deviceId) = 0;
    virtual Result<std::vector<Protocol::AudioFilterInfo>> ListAudioFilters(const std::string& name) const = 0;
    virtual Status SetAudioFilter(const std::string& name, const std::string& kind, bool enabled,
                                  const nlohmann::json& values) = 0;
    virtual std::vector<Protocol::AudioLevel> ReadAudioLevels() const = 0;

    virtual OutputCounters ReadCounters() const = 0;

    virtual Status ConfigureOutput(const OutputConfiguration& configuration) = 0;
    virtual Result<Protocol::VideoConfigureResponse> ConfigureVideo(const VideoConfiguration& configuration) = 0;

    virtual Result<PreviewSize> StartPreviewCapture(int width, int framesPerSecond, PreviewFrameHandler handler) = 0;
    virtual void StopPreviewCapture() = 0;

    virtual bool SupportsSharedPreview() const {
        return false;
    }
    virtual Result<SharedPreviewInfo> StartSharedPreview(unsigned long, SharedFrameHandler) {
        return Fail(Protocol::ErrorCode::InvalidState, "the shared texture preview is not available");
    }
    virtual void StopSharedPreview() {}
};

}
