#pragma once

#include <cstdint>
#include <optional>
#include <stdexcept>
#include <string>
#include <string_view>
#include <vector>

#include <nlohmann/json.hpp>

namespace StreamStudio::Protocol {

inline constexpr int ProtocolVersion = 1;

enum class ErrorCode {
    InvalidMessage,
    UnknownCommand,
    InvalidPayload,
    InvalidState,
    NotFound,
    AlreadyExists,
    ObsFailure,
    Unauthorized,
    Internal
};

inline std::string_view ToString(ErrorCode value) {
    switch (value) {
    case ErrorCode::InvalidMessage:
        return "InvalidMessage";
    case ErrorCode::UnknownCommand:
        return "UnknownCommand";
    case ErrorCode::InvalidPayload:
        return "InvalidPayload";
    case ErrorCode::InvalidState:
        return "InvalidState";
    case ErrorCode::NotFound:
        return "NotFound";
    case ErrorCode::AlreadyExists:
        return "AlreadyExists";
    case ErrorCode::ObsFailure:
        return "ObsFailure";
    case ErrorCode::Unauthorized:
        return "Unauthorized";
    case ErrorCode::Internal:
        return "Internal";
    }
    return "";
}

inline std::optional<ErrorCode> ParseErrorCode(std::string_view text) {
    if (text == "InvalidMessage") {
        return ErrorCode::InvalidMessage;
    }
    if (text == "UnknownCommand") {
        return ErrorCode::UnknownCommand;
    }
    if (text == "InvalidPayload") {
        return ErrorCode::InvalidPayload;
    }
    if (text == "InvalidState") {
        return ErrorCode::InvalidState;
    }
    if (text == "NotFound") {
        return ErrorCode::NotFound;
    }
    if (text == "AlreadyExists") {
        return ErrorCode::AlreadyExists;
    }
    if (text == "ObsFailure") {
        return ErrorCode::ObsFailure;
    }
    if (text == "Unauthorized") {
        return ErrorCode::Unauthorized;
    }
    if (text == "Internal") {
        return ErrorCode::Internal;
    }
    return std::nullopt;
}

inline void to_json(nlohmann::json& target, const ErrorCode& value) {
    target = std::string(ToString(value));
}

inline void from_json(const nlohmann::json& source, ErrorCode& value) {
    const auto parsed = ParseErrorCode(source.get<std::string>());
    if (!parsed) {
        throw std::invalid_argument("invalid ErrorCode value");
    }
    value = *parsed;
}

enum class StreamState {
    Idle,
    Starting,
    Live,
    Reconnecting,
    Stopping,
    Failed
};

inline std::string_view ToString(StreamState value) {
    switch (value) {
    case StreamState::Idle:
        return "Idle";
    case StreamState::Starting:
        return "Starting";
    case StreamState::Live:
        return "Live";
    case StreamState::Reconnecting:
        return "Reconnecting";
    case StreamState::Stopping:
        return "Stopping";
    case StreamState::Failed:
        return "Failed";
    }
    return "";
}

inline std::optional<StreamState> ParseStreamState(std::string_view text) {
    if (text == "Idle") {
        return StreamState::Idle;
    }
    if (text == "Starting") {
        return StreamState::Starting;
    }
    if (text == "Live") {
        return StreamState::Live;
    }
    if (text == "Reconnecting") {
        return StreamState::Reconnecting;
    }
    if (text == "Stopping") {
        return StreamState::Stopping;
    }
    if (text == "Failed") {
        return StreamState::Failed;
    }
    return std::nullopt;
}

inline void to_json(nlohmann::json& target, const StreamState& value) {
    target = std::string(ToString(value));
}

inline void from_json(const nlohmann::json& source, StreamState& value) {
    const auto parsed = ParseStreamState(source.get<std::string>());
    if (!parsed) {
        throw std::invalid_argument("invalid StreamState value");
    }
    value = *parsed;
}

enum class StreamProtocol {
    Rtmp,
    Srt
};

inline std::string_view ToString(StreamProtocol value) {
    switch (value) {
    case StreamProtocol::Rtmp:
        return "Rtmp";
    case StreamProtocol::Srt:
        return "Srt";
    }
    return "";
}

inline std::optional<StreamProtocol> ParseStreamProtocol(std::string_view text) {
    if (text == "Rtmp") {
        return StreamProtocol::Rtmp;
    }
    if (text == "Srt") {
        return StreamProtocol::Srt;
    }
    return std::nullopt;
}

inline void to_json(nlohmann::json& target, const StreamProtocol& value) {
    target = std::string(ToString(value));
}

inline void from_json(const nlohmann::json& source, StreamProtocol& value) {
    const auto parsed = ParseStreamProtocol(source.get<std::string>());
    if (!parsed) {
        throw std::invalid_argument("invalid StreamProtocol value");
    }
    value = *parsed;
}

enum class PreviewMode {
    SharedTexture,
    FrameStream,
    Unavailable
};

inline std::string_view ToString(PreviewMode value) {
    switch (value) {
    case PreviewMode::SharedTexture:
        return "SharedTexture";
    case PreviewMode::FrameStream:
        return "FrameStream";
    case PreviewMode::Unavailable:
        return "Unavailable";
    }
    return "";
}

inline std::optional<PreviewMode> ParsePreviewMode(std::string_view text) {
    if (text == "SharedTexture") {
        return PreviewMode::SharedTexture;
    }
    if (text == "FrameStream") {
        return PreviewMode::FrameStream;
    }
    if (text == "Unavailable") {
        return PreviewMode::Unavailable;
    }
    return std::nullopt;
}

inline void to_json(nlohmann::json& target, const PreviewMode& value) {
    target = std::string(ToString(value));
}

inline void from_json(const nlohmann::json& source, PreviewMode& value) {
    const auto parsed = ParsePreviewMode(source.get<std::string>());
    if (!parsed) {
        throw std::invalid_argument("invalid PreviewMode value");
    }
    value = *parsed;
}

enum class AudioDeviceKind {
    Input,
    Output
};

inline std::string_view ToString(AudioDeviceKind value) {
    switch (value) {
    case AudioDeviceKind::Input:
        return "Input";
    case AudioDeviceKind::Output:
        return "Output";
    }
    return "";
}

inline std::optional<AudioDeviceKind> ParseAudioDeviceKind(std::string_view text) {
    if (text == "Input") {
        return AudioDeviceKind::Input;
    }
    if (text == "Output") {
        return AudioDeviceKind::Output;
    }
    return std::nullopt;
}

inline void to_json(nlohmann::json& target, const AudioDeviceKind& value) {
    target = std::string(ToString(value));
}

inline void from_json(const nlohmann::json& source, AudioDeviceKind& value) {
    const auto parsed = ParseAudioDeviceKind(source.get<std::string>());
    if (!parsed) {
        throw std::invalid_argument("invalid AudioDeviceKind value");
    }
    value = *parsed;
}

enum class PropertyType {
    Bool,
    Int,
    Float,
    Text,
    Multiline,
    Path,
    Color,
    List
};

inline std::string_view ToString(PropertyType value) {
    switch (value) {
    case PropertyType::Bool:
        return "Bool";
    case PropertyType::Int:
        return "Int";
    case PropertyType::Float:
        return "Float";
    case PropertyType::Text:
        return "Text";
    case PropertyType::Multiline:
        return "Multiline";
    case PropertyType::Path:
        return "Path";
    case PropertyType::Color:
        return "Color";
    case PropertyType::List:
        return "List";
    }
    return "";
}

inline std::optional<PropertyType> ParsePropertyType(std::string_view text) {
    if (text == "Bool") {
        return PropertyType::Bool;
    }
    if (text == "Int") {
        return PropertyType::Int;
    }
    if (text == "Float") {
        return PropertyType::Float;
    }
    if (text == "Text") {
        return PropertyType::Text;
    }
    if (text == "Multiline") {
        return PropertyType::Multiline;
    }
    if (text == "Path") {
        return PropertyType::Path;
    }
    if (text == "Color") {
        return PropertyType::Color;
    }
    if (text == "List") {
        return PropertyType::List;
    }
    return std::nullopt;
}

inline void to_json(nlohmann::json& target, const PropertyType& value) {
    target = std::string(ToString(value));
}

inline void from_json(const nlohmann::json& source, PropertyType& value) {
    const auto parsed = ParsePropertyType(source.get<std::string>());
    if (!parsed) {
        throw std::invalid_argument("invalid PropertyType value");
    }
    value = *parsed;
}

enum class VideoEncoder {
    Auto,
    X264,
    Nvenc,
    Amf
};

inline std::string_view ToString(VideoEncoder value) {
    switch (value) {
    case VideoEncoder::Auto:
        return "Auto";
    case VideoEncoder::X264:
        return "X264";
    case VideoEncoder::Nvenc:
        return "Nvenc";
    case VideoEncoder::Amf:
        return "Amf";
    }
    return "";
}

inline std::optional<VideoEncoder> ParseVideoEncoder(std::string_view text) {
    if (text == "Auto") {
        return VideoEncoder::Auto;
    }
    if (text == "X264") {
        return VideoEncoder::X264;
    }
    if (text == "Nvenc") {
        return VideoEncoder::Nvenc;
    }
    if (text == "Amf") {
        return VideoEncoder::Amf;
    }
    return std::nullopt;
}

inline void to_json(nlohmann::json& target, const VideoEncoder& value) {
    target = std::string(ToString(value));
}

inline void from_json(const nlohmann::json& source, VideoEncoder& value) {
    const auto parsed = ParseVideoEncoder(source.get<std::string>());
    if (!parsed) {
        throw std::invalid_argument("invalid VideoEncoder value");
    }
    value = *parsed;
}

enum class ScaleFilter {
    Bilinear,
    Bicubic,
    Lanczos,
    Area
};

inline std::string_view ToString(ScaleFilter value) {
    switch (value) {
    case ScaleFilter::Bilinear:
        return "Bilinear";
    case ScaleFilter::Bicubic:
        return "Bicubic";
    case ScaleFilter::Lanczos:
        return "Lanczos";
    case ScaleFilter::Area:
        return "Area";
    }
    return "";
}

inline std::optional<ScaleFilter> ParseScaleFilter(std::string_view text) {
    if (text == "Bilinear") {
        return ScaleFilter::Bilinear;
    }
    if (text == "Bicubic") {
        return ScaleFilter::Bicubic;
    }
    if (text == "Lanczos") {
        return ScaleFilter::Lanczos;
    }
    if (text == "Area") {
        return ScaleFilter::Area;
    }
    return std::nullopt;
}

inline void to_json(nlohmann::json& target, const ScaleFilter& value) {
    target = std::string(ToString(value));
}

inline void from_json(const nlohmann::json& source, ScaleFilter& value) {
    const auto parsed = ParseScaleFilter(source.get<std::string>());
    if (!parsed) {
        throw std::invalid_argument("invalid ScaleFilter value");
    }
    value = *parsed;
}

enum class DestinationState {
    Starting,
    Live,
    Reconnecting,
    Failed,
    Stopped
};

inline std::string_view ToString(DestinationState value) {
    switch (value) {
    case DestinationState::Starting:
        return "Starting";
    case DestinationState::Live:
        return "Live";
    case DestinationState::Reconnecting:
        return "Reconnecting";
    case DestinationState::Failed:
        return "Failed";
    case DestinationState::Stopped:
        return "Stopped";
    }
    return "";
}

inline std::optional<DestinationState> ParseDestinationState(std::string_view text) {
    if (text == "Starting") {
        return DestinationState::Starting;
    }
    if (text == "Live") {
        return DestinationState::Live;
    }
    if (text == "Reconnecting") {
        return DestinationState::Reconnecting;
    }
    if (text == "Failed") {
        return DestinationState::Failed;
    }
    if (text == "Stopped") {
        return DestinationState::Stopped;
    }
    return std::nullopt;
}

inline void to_json(nlohmann::json& target, const DestinationState& value) {
    target = std::string(ToString(value));
}

inline void from_json(const nlohmann::json& source, DestinationState& value) {
    const auto parsed = ParseDestinationState(source.get<std::string>());
    if (!parsed) {
        throw std::invalid_argument("invalid DestinationState value");
    }
    value = *parsed;
}

struct SceneInfo {
    std::string name{};
    bool isActive{};
};

inline void to_json(nlohmann::json& target, const SceneInfo& value) {
    target = nlohmann::json{
        {"name", value.name},
        {"isActive", value.isActive}
    };
}

inline void from_json(const nlohmann::json& source, SceneInfo& value) {
    source.at("name").get_to(value.name);
    source.at("isActive").get_to(value.isActive);
}

struct AudioChannelInfo {
    std::string name{};
    double volume{};
    bool muted{};
    std::string deviceId{};
    AudioDeviceKind kind{};
    bool monitoring{};
    std::int64_t syncOffsetMs{};
};

inline void to_json(nlohmann::json& target, const AudioChannelInfo& value) {
    target = nlohmann::json{
        {"name", value.name},
        {"volume", value.volume},
        {"muted", value.muted},
        {"deviceId", value.deviceId},
        {"kind", value.kind},
        {"monitoring", value.monitoring},
        {"syncOffsetMs", value.syncOffsetMs}
    };
}

inline void from_json(const nlohmann::json& source, AudioChannelInfo& value) {
    source.at("name").get_to(value.name);
    source.at("volume").get_to(value.volume);
    source.at("muted").get_to(value.muted);
    source.at("deviceId").get_to(value.deviceId);
    source.at("kind").get_to(value.kind);
    source.at("monitoring").get_to(value.monitoring);
    source.at("syncOffsetMs").get_to(value.syncOffsetMs);
}

struct AudioFilterInfo {
    std::string kind{};
    bool enabled{};
    nlohmann::json values{};
};

inline void to_json(nlohmann::json& target, const AudioFilterInfo& value) {
    target = nlohmann::json{
        {"kind", value.kind},
        {"enabled", value.enabled},
        {"values", value.values}
    };
}

inline void from_json(const nlohmann::json& source, AudioFilterInfo& value) {
    source.at("kind").get_to(value.kind);
    source.at("enabled").get_to(value.enabled);
    source.at("values").get_to(value.values);
}

struct AudioDeviceInfo {
    std::string id{};
    std::string name{};
    AudioDeviceKind kind{};
    bool isMonitor{};
};

inline void to_json(nlohmann::json& target, const AudioDeviceInfo& value) {
    target = nlohmann::json{
        {"id", value.id},
        {"name", value.name},
        {"kind", value.kind},
        {"isMonitor", value.isMonitor}
    };
}

inline void from_json(const nlohmann::json& source, AudioDeviceInfo& value) {
    source.at("id").get_to(value.id);
    source.at("name").get_to(value.name);
    source.at("kind").get_to(value.kind);
    source.at("isMonitor").get_to(value.isMonitor);
}

struct AudioLevel {
    std::string name{};
    double peakDb{};
    double rmsDb{};
};

inline void to_json(nlohmann::json& target, const AudioLevel& value) {
    target = nlohmann::json{
        {"name", value.name},
        {"peakDb", value.peakDb},
        {"rmsDb", value.rmsDb}
    };
}

inline void from_json(const nlohmann::json& source, AudioLevel& value) {
    source.at("name").get_to(value.name);
    source.at("peakDb").get_to(value.peakDb);
    source.at("rmsDb").get_to(value.rmsDb);
}

struct StatsSnapshot {
    double fps{};
    std::int64_t totalFrames{};
    std::int64_t droppedFrames{};
    double bitrateKbps{};
    double cpuUsagePercent{};
    double gpuUsagePercent{};
    StreamState streamState{};
    bool isRecording{};
    std::int64_t uptimeSeconds{};
    std::int64_t laggedFrames{};
    std::int64_t networkDroppedFrames{};
    double congestion{};
};

inline void to_json(nlohmann::json& target, const StatsSnapshot& value) {
    target = nlohmann::json{
        {"fps", value.fps},
        {"totalFrames", value.totalFrames},
        {"droppedFrames", value.droppedFrames},
        {"bitrateKbps", value.bitrateKbps},
        {"cpuUsagePercent", value.cpuUsagePercent},
        {"gpuUsagePercent", value.gpuUsagePercent},
        {"streamState", value.streamState},
        {"isRecording", value.isRecording},
        {"uptimeSeconds", value.uptimeSeconds},
        {"laggedFrames", value.laggedFrames},
        {"networkDroppedFrames", value.networkDroppedFrames},
        {"congestion", value.congestion}
    };
}

inline void from_json(const nlohmann::json& source, StatsSnapshot& value) {
    source.at("fps").get_to(value.fps);
    source.at("totalFrames").get_to(value.totalFrames);
    source.at("droppedFrames").get_to(value.droppedFrames);
    source.at("bitrateKbps").get_to(value.bitrateKbps);
    source.at("cpuUsagePercent").get_to(value.cpuUsagePercent);
    source.at("gpuUsagePercent").get_to(value.gpuUsagePercent);
    source.at("streamState").get_to(value.streamState);
    source.at("isRecording").get_to(value.isRecording);
    source.at("uptimeSeconds").get_to(value.uptimeSeconds);
    source.at("laggedFrames").get_to(value.laggedFrames);
    source.at("networkDroppedFrames").get_to(value.networkDroppedFrames);
    source.at("congestion").get_to(value.congestion);
}

struct PropertyOption {
    nlohmann::json value{};
    std::string label{};
};

inline void to_json(nlohmann::json& target, const PropertyOption& value) {
    target = nlohmann::json{
        {"value", value.value},
        {"label", value.label}
    };
}

inline void from_json(const nlohmann::json& source, PropertyOption& value) {
    source.at("value").get_to(value.value);
    source.at("label").get_to(value.label);
}

struct PropertyDefinition {
    std::string key{};
    std::string label{};
    PropertyType type{};
    std::string group{};
    std::string description{};
    double min{};
    double max{};
    double step{};
    std::string suffix{};
    std::vector<PropertyOption> options{};
    bool allowCustomValue{};
    nlohmann::json defaultValue{};
    std::string showWhenKey{};
    nlohmann::json showWhenValue{};
    bool hidden{};
    bool disabled{};
};

inline void to_json(nlohmann::json& target, const PropertyDefinition& value) {
    target = nlohmann::json{
        {"key", value.key},
        {"label", value.label},
        {"type", value.type},
        {"group", value.group},
        {"description", value.description},
        {"min", value.min},
        {"max", value.max},
        {"step", value.step},
        {"suffix", value.suffix},
        {"options", value.options},
        {"allowCustomValue", value.allowCustomValue},
        {"defaultValue", value.defaultValue},
        {"showWhenKey", value.showWhenKey},
        {"showWhenValue", value.showWhenValue},
        {"hidden", value.hidden},
        {"disabled", value.disabled}
    };
}

inline void from_json(const nlohmann::json& source, PropertyDefinition& value) {
    source.at("key").get_to(value.key);
    source.at("label").get_to(value.label);
    source.at("type").get_to(value.type);
    source.at("group").get_to(value.group);
    source.at("description").get_to(value.description);
    source.at("min").get_to(value.min);
    source.at("max").get_to(value.max);
    source.at("step").get_to(value.step);
    source.at("suffix").get_to(value.suffix);
    source.at("options").get_to(value.options);
    source.at("allowCustomValue").get_to(value.allowCustomValue);
    source.at("defaultValue").get_to(value.defaultValue);
    source.at("showWhenKey").get_to(value.showWhenKey);
    source.at("showWhenValue").get_to(value.showWhenValue);
    source.at("hidden").get_to(value.hidden);
    source.at("disabled").get_to(value.disabled);
}

struct SourceInfo {
    std::string name{};
    std::string kind{};
    bool visible{};
    bool locked{};
};

inline void to_json(nlohmann::json& target, const SourceInfo& value) {
    target = nlohmann::json{
        {"name", value.name},
        {"kind", value.kind},
        {"visible", value.visible},
        {"locked", value.locked}
    };
}

inline void from_json(const nlohmann::json& source, SourceInfo& value) {
    source.at("name").get_to(value.name);
    source.at("kind").get_to(value.kind);
    source.at("visible").get_to(value.visible);
    source.at("locked").get_to(value.locked);
}

struct SourceLayoutItem {
    std::string name{};
    double x{};
    double y{};
    double width{};
    double height{};
    double rotation{};
    bool visible{};
    bool locked{};
};

inline void to_json(nlohmann::json& target, const SourceLayoutItem& value) {
    target = nlohmann::json{
        {"name", value.name},
        {"x", value.x},
        {"y", value.y},
        {"width", value.width},
        {"height", value.height},
        {"rotation", value.rotation},
        {"visible", value.visible},
        {"locked", value.locked}
    };
}

inline void from_json(const nlohmann::json& source, SourceLayoutItem& value) {
    source.at("name").get_to(value.name);
    source.at("x").get_to(value.x);
    source.at("y").get_to(value.y);
    source.at("width").get_to(value.width);
    source.at("height").get_to(value.height);
    source.at("rotation").get_to(value.rotation);
    source.at("visible").get_to(value.visible);
    source.at("locked").get_to(value.locked);
}

struct StreamDestination {
    std::string id{};
    StreamProtocol protocol{};
    std::string url{};
    std::string key{};
};

inline void to_json(nlohmann::json& target, const StreamDestination& value) {
    target = nlohmann::json{
        {"id", value.id},
        {"protocol", value.protocol},
        {"url", value.url},
        {"key", value.key}
    };
}

inline void from_json(const nlohmann::json& source, StreamDestination& value) {
    source.at("id").get_to(value.id);
    source.at("protocol").get_to(value.protocol);
    source.at("url").get_to(value.url);
    source.at("key").get_to(value.key);
}

struct DestinationStatus {
    std::string id{};
    DestinationState state{};
    std::string reason{};
};

inline void to_json(nlohmann::json& target, const DestinationStatus& value) {
    target = nlohmann::json{
        {"id", value.id},
        {"state", value.state},
        {"reason", value.reason}
    };
}

inline void from_json(const nlohmann::json& source, DestinationStatus& value) {
    source.at("id").get_to(value.id);
    source.at("state").get_to(value.state);
    source.at("reason").get_to(value.reason);
}

struct StreamStateChanged {
    StreamState state{};
    std::string reason{};
};

inline void to_json(nlohmann::json& target, const StreamStateChanged& value) {
    target = nlohmann::json{
        {"state", value.state},
        {"reason", value.reason}
    };
}

inline void from_json(const nlohmann::json& source, StreamStateChanged& value) {
    source.at("state").get_to(value.state);
    source.at("reason").get_to(value.reason);
}

struct SceneListChanged {
    std::vector<SceneInfo> scenes{};
};

inline void to_json(nlohmann::json& target, const SceneListChanged& value) {
    target = nlohmann::json{
        {"scenes", value.scenes}
    };
}

inline void from_json(const nlohmann::json& source, SceneListChanged& value) {
    source.at("scenes").get_to(value.scenes);
}

struct AudioLevelsUpdated {
    std::vector<AudioLevel> levels{};
};

inline void to_json(nlohmann::json& target, const AudioLevelsUpdated& value) {
    target = nlohmann::json{
        {"levels", value.levels}
    };
}

inline void from_json(const nlohmann::json& source, AudioLevelsUpdated& value) {
    source.at("levels").get_to(value.levels);
}

struct DestinationsChanged {
    std::vector<DestinationStatus> destinations{};
};

inline void to_json(nlohmann::json& target, const DestinationsChanged& value) {
    target = nlohmann::json{
        {"destinations", value.destinations}
    };
}

inline void from_json(const nlohmann::json& source, DestinationsChanged& value) {
    source.at("destinations").get_to(value.destinations);
}

struct SystemPingRequest {
};

inline void to_json(nlohmann::json& target, const SystemPingRequest& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, SystemPingRequest& value) {
    (void)source;
    (void)value;
}

struct SystemPingResponse {
    std::int64_t serverTimeMs{};
};

inline void to_json(nlohmann::json& target, const SystemPingResponse& value) {
    target = nlohmann::json{
        {"serverTimeMs", value.serverTimeMs}
    };
}

inline void from_json(const nlohmann::json& source, SystemPingResponse& value) {
    source.at("serverTimeMs").get_to(value.serverTimeMs);
}

struct SystemGetInfoRequest {
};

inline void to_json(nlohmann::json& target, const SystemGetInfoRequest& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, SystemGetInfoRequest& value) {
    (void)source;
    (void)value;
}

struct SystemGetInfoResponse {
    std::string backendVersion{};
    std::int64_t protocolVersion{};
    bool obsAvailable{};
};

inline void to_json(nlohmann::json& target, const SystemGetInfoResponse& value) {
    target = nlohmann::json{
        {"backendVersion", value.backendVersion},
        {"protocolVersion", value.protocolVersion},
        {"obsAvailable", value.obsAvailable}
    };
}

inline void from_json(const nlohmann::json& source, SystemGetInfoResponse& value) {
    source.at("backendVersion").get_to(value.backendVersion);
    source.at("protocolVersion").get_to(value.protocolVersion);
    source.at("obsAvailable").get_to(value.obsAvailable);
}

struct SystemShutdownRequest {
};

inline void to_json(nlohmann::json& target, const SystemShutdownRequest& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, SystemShutdownRequest& value) {
    (void)source;
    (void)value;
}

struct SystemShutdownResponse {
};

inline void to_json(nlohmann::json& target, const SystemShutdownResponse& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, SystemShutdownResponse& value) {
    (void)source;
    (void)value;
}

struct SceneListRequest {
};

inline void to_json(nlohmann::json& target, const SceneListRequest& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, SceneListRequest& value) {
    (void)source;
    (void)value;
}

struct SceneListResponse {
    std::vector<SceneInfo> scenes{};
};

inline void to_json(nlohmann::json& target, const SceneListResponse& value) {
    target = nlohmann::json{
        {"scenes", value.scenes}
    };
}

inline void from_json(const nlohmann::json& source, SceneListResponse& value) {
    source.at("scenes").get_to(value.scenes);
}

struct SceneCreateRequest {
    std::string name{};
};

inline void to_json(nlohmann::json& target, const SceneCreateRequest& value) {
    target = nlohmann::json{
        {"name", value.name}
    };
}

inline void from_json(const nlohmann::json& source, SceneCreateRequest& value) {
    source.at("name").get_to(value.name);
}

struct SceneCreateResponse {
};

inline void to_json(nlohmann::json& target, const SceneCreateResponse& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, SceneCreateResponse& value) {
    (void)source;
    (void)value;
}

struct SceneRemoveRequest {
    std::string name{};
};

inline void to_json(nlohmann::json& target, const SceneRemoveRequest& value) {
    target = nlohmann::json{
        {"name", value.name}
    };
}

inline void from_json(const nlohmann::json& source, SceneRemoveRequest& value) {
    source.at("name").get_to(value.name);
}

struct SceneRemoveResponse {
};

inline void to_json(nlohmann::json& target, const SceneRemoveResponse& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, SceneRemoveResponse& value) {
    (void)source;
    (void)value;
}

struct SceneActivateRequest {
    std::string name{};
};

inline void to_json(nlohmann::json& target, const SceneActivateRequest& value) {
    target = nlohmann::json{
        {"name", value.name}
    };
}

inline void from_json(const nlohmann::json& source, SceneActivateRequest& value) {
    source.at("name").get_to(value.name);
}

struct SceneActivateResponse {
};

inline void to_json(nlohmann::json& target, const SceneActivateResponse& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, SceneActivateResponse& value) {
    (void)source;
    (void)value;
}

struct SceneRenameRequest {
    std::string name{};
    std::string newName{};
};

inline void to_json(nlohmann::json& target, const SceneRenameRequest& value) {
    target = nlohmann::json{
        {"name", value.name},
        {"newName", value.newName}
    };
}

inline void from_json(const nlohmann::json& source, SceneRenameRequest& value) {
    source.at("name").get_to(value.name);
    source.at("newName").get_to(value.newName);
}

struct SceneRenameResponse {
};

inline void to_json(nlohmann::json& target, const SceneRenameResponse& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, SceneRenameResponse& value) {
    (void)source;
    (void)value;
}

struct SceneSetOrderRequest {
    std::vector<std::string> names{};
};

inline void to_json(nlohmann::json& target, const SceneSetOrderRequest& value) {
    target = nlohmann::json{
        {"names", value.names}
    };
}

inline void from_json(const nlohmann::json& source, SceneSetOrderRequest& value) {
    source.at("names").get_to(value.names);
}

struct SceneSetOrderResponse {
};

inline void to_json(nlohmann::json& target, const SceneSetOrderResponse& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, SceneSetOrderResponse& value) {
    (void)source;
    (void)value;
}

struct SourceAddRequest {
    std::string sceneName{};
    std::string sourceName{};
    std::string kind{};
};

inline void to_json(nlohmann::json& target, const SourceAddRequest& value) {
    target = nlohmann::json{
        {"sceneName", value.sceneName},
        {"sourceName", value.sourceName},
        {"kind", value.kind}
    };
}

inline void from_json(const nlohmann::json& source, SourceAddRequest& value) {
    source.at("sceneName").get_to(value.sceneName);
    source.at("sourceName").get_to(value.sourceName);
    source.at("kind").get_to(value.kind);
}

struct SourceAddResponse {
};

inline void to_json(nlohmann::json& target, const SourceAddResponse& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, SourceAddResponse& value) {
    (void)source;
    (void)value;
}

struct SourceRenameRequest {
    std::string sceneName{};
    std::string sourceName{};
    std::string newName{};
};

inline void to_json(nlohmann::json& target, const SourceRenameRequest& value) {
    target = nlohmann::json{
        {"sceneName", value.sceneName},
        {"sourceName", value.sourceName},
        {"newName", value.newName}
    };
}

inline void from_json(const nlohmann::json& source, SourceRenameRequest& value) {
    source.at("sceneName").get_to(value.sceneName);
    source.at("sourceName").get_to(value.sourceName);
    source.at("newName").get_to(value.newName);
}

struct SourceRenameResponse {
};

inline void to_json(nlohmann::json& target, const SourceRenameResponse& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, SourceRenameResponse& value) {
    (void)source;
    (void)value;
}

struct SourceRemoveRequest {
    std::string sceneName{};
    std::string sourceName{};
};

inline void to_json(nlohmann::json& target, const SourceRemoveRequest& value) {
    target = nlohmann::json{
        {"sceneName", value.sceneName},
        {"sourceName", value.sourceName}
    };
}

inline void from_json(const nlohmann::json& source, SourceRemoveRequest& value) {
    source.at("sceneName").get_to(value.sceneName);
    source.at("sourceName").get_to(value.sourceName);
}

struct SourceRemoveResponse {
};

inline void to_json(nlohmann::json& target, const SourceRemoveResponse& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, SourceRemoveResponse& value) {
    (void)source;
    (void)value;
}

struct StreamStartRequest {
    StreamProtocol protocol{};
    std::string url{};
    std::string key{};
    std::int64_t bitrateKbps{};
};

inline void to_json(nlohmann::json& target, const StreamStartRequest& value) {
    target = nlohmann::json{
        {"protocol", value.protocol},
        {"url", value.url},
        {"key", value.key},
        {"bitrateKbps", value.bitrateKbps}
    };
}

inline void from_json(const nlohmann::json& source, StreamStartRequest& value) {
    source.at("protocol").get_to(value.protocol);
    source.at("url").get_to(value.url);
    source.at("key").get_to(value.key);
    source.at("bitrateKbps").get_to(value.bitrateKbps);
}

struct StreamStartResponse {
};

inline void to_json(nlohmann::json& target, const StreamStartResponse& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, StreamStartResponse& value) {
    (void)source;
    (void)value;
}

struct StreamStopRequest {
};

inline void to_json(nlohmann::json& target, const StreamStopRequest& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, StreamStopRequest& value) {
    (void)source;
    (void)value;
}

struct StreamStopResponse {
};

inline void to_json(nlohmann::json& target, const StreamStopResponse& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, StreamStopResponse& value) {
    (void)source;
    (void)value;
}

struct RecordingStartRequest {
    std::string path{};
};

inline void to_json(nlohmann::json& target, const RecordingStartRequest& value) {
    target = nlohmann::json{
        {"path", value.path}
    };
}

inline void from_json(const nlohmann::json& source, RecordingStartRequest& value) {
    source.at("path").get_to(value.path);
}

struct RecordingStartResponse {
};

inline void to_json(nlohmann::json& target, const RecordingStartResponse& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, RecordingStartResponse& value) {
    (void)source;
    (void)value;
}

struct RecordingStopRequest {
};

inline void to_json(nlohmann::json& target, const RecordingStopRequest& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, RecordingStopRequest& value) {
    (void)source;
    (void)value;
}

struct RecordingStopResponse {
};

inline void to_json(nlohmann::json& target, const RecordingStopResponse& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, RecordingStopResponse& value) {
    (void)source;
    (void)value;
}

struct AudioListRequest {
};

inline void to_json(nlohmann::json& target, const AudioListRequest& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, AudioListRequest& value) {
    (void)source;
    (void)value;
}

struct AudioListResponse {
    std::vector<AudioChannelInfo> channels{};
};

inline void to_json(nlohmann::json& target, const AudioListResponse& value) {
    target = nlohmann::json{
        {"channels", value.channels}
    };
}

inline void from_json(const nlohmann::json& source, AudioListResponse& value) {
    source.at("channels").get_to(value.channels);
}

struct AudioSetVolumeRequest {
    std::string name{};
    double volume{};
};

inline void to_json(nlohmann::json& target, const AudioSetVolumeRequest& value) {
    target = nlohmann::json{
        {"name", value.name},
        {"volume", value.volume}
    };
}

inline void from_json(const nlohmann::json& source, AudioSetVolumeRequest& value) {
    source.at("name").get_to(value.name);
    source.at("volume").get_to(value.volume);
}

struct AudioSetVolumeResponse {
};

inline void to_json(nlohmann::json& target, const AudioSetVolumeResponse& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, AudioSetVolumeResponse& value) {
    (void)source;
    (void)value;
}

struct AudioSetMutedRequest {
    std::string name{};
    bool muted{};
};

inline void to_json(nlohmann::json& target, const AudioSetMutedRequest& value) {
    target = nlohmann::json{
        {"name", value.name},
        {"muted", value.muted}
    };
}

inline void from_json(const nlohmann::json& source, AudioSetMutedRequest& value) {
    source.at("name").get_to(value.name);
    source.at("muted").get_to(value.muted);
}

struct AudioSetMutedResponse {
};

inline void to_json(nlohmann::json& target, const AudioSetMutedResponse& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, AudioSetMutedResponse& value) {
    (void)source;
    (void)value;
}

struct AudioListDevicesRequest {
};

inline void to_json(nlohmann::json& target, const AudioListDevicesRequest& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, AudioListDevicesRequest& value) {
    (void)source;
    (void)value;
}

struct AudioListDevicesResponse {
    std::vector<AudioDeviceInfo> devices{};
};

inline void to_json(nlohmann::json& target, const AudioListDevicesResponse& value) {
    target = nlohmann::json{
        {"devices", value.devices}
    };
}

inline void from_json(const nlohmann::json& source, AudioListDevicesResponse& value) {
    source.at("devices").get_to(value.devices);
}

struct AudioSetDeviceRequest {
    std::string name{};
    std::string deviceId{};
};

inline void to_json(nlohmann::json& target, const AudioSetDeviceRequest& value) {
    target = nlohmann::json{
        {"name", value.name},
        {"deviceId", value.deviceId}
    };
}

inline void from_json(const nlohmann::json& source, AudioSetDeviceRequest& value) {
    source.at("name").get_to(value.name);
    source.at("deviceId").get_to(value.deviceId);
}

struct AudioSetDeviceResponse {
};

inline void to_json(nlohmann::json& target, const AudioSetDeviceResponse& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, AudioSetDeviceResponse& value) {
    (void)source;
    (void)value;
}

struct PreviewGetInfoRequest {
};

inline void to_json(nlohmann::json& target, const PreviewGetInfoRequest& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, PreviewGetInfoRequest& value) {
    (void)source;
    (void)value;
}

struct PreviewGetInfoResponse {
    PreviewMode mode{};
    bool active{};
};

inline void to_json(nlohmann::json& target, const PreviewGetInfoResponse& value) {
    target = nlohmann::json{
        {"mode", value.mode},
        {"active", value.active}
    };
}

inline void from_json(const nlohmann::json& source, PreviewGetInfoResponse& value) {
    source.at("mode").get_to(value.mode);
    source.at("active").get_to(value.active);
}

struct SourceListRequest {
    std::string sceneName{};
};

inline void to_json(nlohmann::json& target, const SourceListRequest& value) {
    target = nlohmann::json{
        {"sceneName", value.sceneName}
    };
}

inline void from_json(const nlohmann::json& source, SourceListRequest& value) {
    source.at("sceneName").get_to(value.sceneName);
}

struct SourceListResponse {
    std::vector<SourceInfo> sources{};
};

inline void to_json(nlohmann::json& target, const SourceListResponse& value) {
    target = nlohmann::json{
        {"sources", value.sources}
    };
}

inline void from_json(const nlohmann::json& source, SourceListResponse& value) {
    source.at("sources").get_to(value.sources);
}

struct SourceGetPropertiesRequest {
    std::string sceneName{};
    std::string sourceName{};
};

inline void to_json(nlohmann::json& target, const SourceGetPropertiesRequest& value) {
    target = nlohmann::json{
        {"sceneName", value.sceneName},
        {"sourceName", value.sourceName}
    };
}

inline void from_json(const nlohmann::json& source, SourceGetPropertiesRequest& value) {
    source.at("sceneName").get_to(value.sceneName);
    source.at("sourceName").get_to(value.sourceName);
}

struct SourceGetPropertiesResponse {
    std::string kind{};
    std::vector<PropertyDefinition> definitions{};
    nlohmann::json values{};
};

inline void to_json(nlohmann::json& target, const SourceGetPropertiesResponse& value) {
    target = nlohmann::json{
        {"kind", value.kind},
        {"definitions", value.definitions},
        {"values", value.values}
    };
}

inline void from_json(const nlohmann::json& source, SourceGetPropertiesResponse& value) {
    source.at("kind").get_to(value.kind);
    source.at("definitions").get_to(value.definitions);
    source.at("values").get_to(value.values);
}

struct SourceSetPropertiesRequest {
    std::string sceneName{};
    std::string sourceName{};
    nlohmann::json values{};
};

inline void to_json(nlohmann::json& target, const SourceSetPropertiesRequest& value) {
    target = nlohmann::json{
        {"sceneName", value.sceneName},
        {"sourceName", value.sourceName},
        {"values", value.values}
    };
}

inline void from_json(const nlohmann::json& source, SourceSetPropertiesRequest& value) {
    source.at("sceneName").get_to(value.sceneName);
    source.at("sourceName").get_to(value.sourceName);
    source.at("values").get_to(value.values);
}

struct SourceSetPropertiesResponse {
    nlohmann::json values{};
};

inline void to_json(nlohmann::json& target, const SourceSetPropertiesResponse& value) {
    target = nlohmann::json{
        {"values", value.values}
    };
}

inline void from_json(const nlohmann::json& source, SourceSetPropertiesResponse& value) {
    source.at("values").get_to(value.values);
}

struct SourceSetFlagsRequest {
    std::string sceneName{};
    std::string sourceName{};
    bool visible{};
    bool locked{};
};

inline void to_json(nlohmann::json& target, const SourceSetFlagsRequest& value) {
    target = nlohmann::json{
        {"sceneName", value.sceneName},
        {"sourceName", value.sourceName},
        {"visible", value.visible},
        {"locked", value.locked}
    };
}

inline void from_json(const nlohmann::json& source, SourceSetFlagsRequest& value) {
    source.at("sceneName").get_to(value.sceneName);
    source.at("sourceName").get_to(value.sourceName);
    source.at("visible").get_to(value.visible);
    source.at("locked").get_to(value.locked);
}

struct SourceSetFlagsResponse {
};

inline void to_json(nlohmann::json& target, const SourceSetFlagsResponse& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, SourceSetFlagsResponse& value) {
    (void)source;
    (void)value;
}

struct PreviewStartRequest {
    std::int64_t width{};
    std::int64_t fps{};
};

inline void to_json(nlohmann::json& target, const PreviewStartRequest& value) {
    target = nlohmann::json{
        {"width", value.width},
        {"fps", value.fps}
    };
}

inline void from_json(const nlohmann::json& source, PreviewStartRequest& value) {
    source.at("width").get_to(value.width);
    source.at("fps").get_to(value.fps);
}

struct PreviewStartResponse {
    std::int64_t frameWidth{};
    std::int64_t frameHeight{};
};

inline void to_json(nlohmann::json& target, const PreviewStartResponse& value) {
    target = nlohmann::json{
        {"frameWidth", value.frameWidth},
        {"frameHeight", value.frameHeight}
    };
}

inline void from_json(const nlohmann::json& source, PreviewStartResponse& value) {
    source.at("frameWidth").get_to(value.frameWidth);
    source.at("frameHeight").get_to(value.frameHeight);
}

struct PreviewStopRequest {
};

inline void to_json(nlohmann::json& target, const PreviewStopRequest& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, PreviewStopRequest& value) {
    (void)source;
    (void)value;
}

struct PreviewStopResponse {
};

inline void to_json(nlohmann::json& target, const PreviewStopResponse& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, PreviewStopResponse& value) {
    (void)source;
    (void)value;
}

struct SourceGetLayoutRequest {
    std::string sceneName{};
};

inline void to_json(nlohmann::json& target, const SourceGetLayoutRequest& value) {
    target = nlohmann::json{
        {"sceneName", value.sceneName}
    };
}

inline void from_json(const nlohmann::json& source, SourceGetLayoutRequest& value) {
    source.at("sceneName").get_to(value.sceneName);
}

struct SourceGetLayoutResponse {
    std::int64_t canvasWidth{};
    std::int64_t canvasHeight{};
    std::vector<SourceLayoutItem> items{};
};

inline void to_json(nlohmann::json& target, const SourceGetLayoutResponse& value) {
    target = nlohmann::json{
        {"canvasWidth", value.canvasWidth},
        {"canvasHeight", value.canvasHeight},
        {"items", value.items}
    };
}

inline void from_json(const nlohmann::json& source, SourceGetLayoutResponse& value) {
    source.at("canvasWidth").get_to(value.canvasWidth);
    source.at("canvasHeight").get_to(value.canvasHeight);
    source.at("items").get_to(value.items);
}

struct SourceSetGeometryRequest {
    std::string sceneName{};
    std::string sourceName{};
    double x{};
    double y{};
    double width{};
    double height{};
};

inline void to_json(nlohmann::json& target, const SourceSetGeometryRequest& value) {
    target = nlohmann::json{
        {"sceneName", value.sceneName},
        {"sourceName", value.sourceName},
        {"x", value.x},
        {"y", value.y},
        {"width", value.width},
        {"height", value.height}
    };
}

inline void from_json(const nlohmann::json& source, SourceSetGeometryRequest& value) {
    source.at("sceneName").get_to(value.sceneName);
    source.at("sourceName").get_to(value.sourceName);
    source.at("x").get_to(value.x);
    source.at("y").get_to(value.y);
    source.at("width").get_to(value.width);
    source.at("height").get_to(value.height);
}

struct SourceSetGeometryResponse {
};

inline void to_json(nlohmann::json& target, const SourceSetGeometryResponse& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, SourceSetGeometryResponse& value) {
    (void)source;
    (void)value;
}

struct AudioSetMonitoringRequest {
    std::string name{};
    bool enabled{};
};

inline void to_json(nlohmann::json& target, const AudioSetMonitoringRequest& value) {
    target = nlohmann::json{
        {"name", value.name},
        {"enabled", value.enabled}
    };
}

inline void from_json(const nlohmann::json& source, AudioSetMonitoringRequest& value) {
    source.at("name").get_to(value.name);
    source.at("enabled").get_to(value.enabled);
}

struct AudioSetMonitoringResponse {
};

inline void to_json(nlohmann::json& target, const AudioSetMonitoringResponse& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, AudioSetMonitoringResponse& value) {
    (void)source;
    (void)value;
}

struct AudioGetFiltersRequest {
    std::string name{};
};

inline void to_json(nlohmann::json& target, const AudioGetFiltersRequest& value) {
    target = nlohmann::json{
        {"name", value.name}
    };
}

inline void from_json(const nlohmann::json& source, AudioGetFiltersRequest& value) {
    source.at("name").get_to(value.name);
}

struct AudioGetFiltersResponse {
    std::vector<AudioFilterInfo> filters{};
};

inline void to_json(nlohmann::json& target, const AudioGetFiltersResponse& value) {
    target = nlohmann::json{
        {"filters", value.filters}
    };
}

inline void from_json(const nlohmann::json& source, AudioGetFiltersResponse& value) {
    source.at("filters").get_to(value.filters);
}

struct AudioSetFilterRequest {
    std::string name{};
    std::string kind{};
    bool enabled{};
    nlohmann::json values{};
};

inline void to_json(nlohmann::json& target, const AudioSetFilterRequest& value) {
    target = nlohmann::json{
        {"name", value.name},
        {"kind", value.kind},
        {"enabled", value.enabled},
        {"values", value.values}
    };
}

inline void from_json(const nlohmann::json& source, AudioSetFilterRequest& value) {
    source.at("name").get_to(value.name);
    source.at("kind").get_to(value.kind);
    source.at("enabled").get_to(value.enabled);
    source.at("values").get_to(value.values);
}

struct AudioSetFilterResponse {
};

inline void to_json(nlohmann::json& target, const AudioSetFilterResponse& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, AudioSetFilterResponse& value) {
    (void)source;
    (void)value;
}

struct SceneGetTransitionRequest {
};

inline void to_json(nlohmann::json& target, const SceneGetTransitionRequest& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, SceneGetTransitionRequest& value) {
    (void)source;
    (void)value;
}

struct SceneGetTransitionResponse {
    std::string kind{};
    std::int64_t durationMs{};
};

inline void to_json(nlohmann::json& target, const SceneGetTransitionResponse& value) {
    target = nlohmann::json{
        {"kind", value.kind},
        {"durationMs", value.durationMs}
    };
}

inline void from_json(const nlohmann::json& source, SceneGetTransitionResponse& value) {
    source.at("kind").get_to(value.kind);
    source.at("durationMs").get_to(value.durationMs);
}

struct SceneSetTransitionRequest {
    std::string kind{};
    std::int64_t durationMs{};
};

inline void to_json(nlohmann::json& target, const SceneSetTransitionRequest& value) {
    target = nlohmann::json{
        {"kind", value.kind},
        {"durationMs", value.durationMs}
    };
}

inline void from_json(const nlohmann::json& source, SceneSetTransitionRequest& value) {
    source.at("kind").get_to(value.kind);
    source.at("durationMs").get_to(value.durationMs);
}

struct SceneSetTransitionResponse {
};

inline void to_json(nlohmann::json& target, const SceneSetTransitionResponse& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, SceneSetTransitionResponse& value) {
    (void)source;
    (void)value;
}

struct AudioSetSyncOffsetRequest {
    std::string name{};
    std::int64_t offsetMs{};
};

inline void to_json(nlohmann::json& target, const AudioSetSyncOffsetRequest& value) {
    target = nlohmann::json{
        {"name", value.name},
        {"offsetMs", value.offsetMs}
    };
}

inline void from_json(const nlohmann::json& source, AudioSetSyncOffsetRequest& value) {
    source.at("name").get_to(value.name);
    source.at("offsetMs").get_to(value.offsetMs);
}

struct AudioSetSyncOffsetResponse {
};

inline void to_json(nlohmann::json& target, const AudioSetSyncOffsetResponse& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, AudioSetSyncOffsetResponse& value) {
    (void)source;
    (void)value;
}

struct SourceSetOrderRequest {
    std::string sceneName{};
    std::vector<std::string> sourceNames{};
};

inline void to_json(nlohmann::json& target, const SourceSetOrderRequest& value) {
    target = nlohmann::json{
        {"sceneName", value.sceneName},
        {"sourceNames", value.sourceNames}
    };
}

inline void from_json(const nlohmann::json& source, SourceSetOrderRequest& value) {
    source.at("sceneName").get_to(value.sceneName);
    source.at("sourceNames").get_to(value.sourceNames);
}

struct SourceSetOrderResponse {
};

inline void to_json(nlohmann::json& target, const SourceSetOrderResponse& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, SourceSetOrderResponse& value) {
    (void)source;
    (void)value;
}

struct OutputConfigureRequest {
    VideoEncoder encoder{};
    std::int64_t audioBitrateKbps{};
    std::int64_t keyframeSeconds{};
    std::string recordingFormat{};
    std::int64_t recordingBitrateKbps{};
    bool reconnectEnabled{};
    std::int64_t reconnectDelaySeconds{};
    std::int64_t reconnectMaxAttempts{};
    std::int64_t recordingQp{};
};

inline void to_json(nlohmann::json& target, const OutputConfigureRequest& value) {
    target = nlohmann::json{
        {"encoder", value.encoder},
        {"audioBitrateKbps", value.audioBitrateKbps},
        {"keyframeSeconds", value.keyframeSeconds},
        {"recordingFormat", value.recordingFormat},
        {"recordingBitrateKbps", value.recordingBitrateKbps},
        {"reconnectEnabled", value.reconnectEnabled},
        {"reconnectDelaySeconds", value.reconnectDelaySeconds},
        {"reconnectMaxAttempts", value.reconnectMaxAttempts},
        {"recordingQp", value.recordingQp}
    };
}

inline void from_json(const nlohmann::json& source, OutputConfigureRequest& value) {
    source.at("encoder").get_to(value.encoder);
    source.at("audioBitrateKbps").get_to(value.audioBitrateKbps);
    source.at("keyframeSeconds").get_to(value.keyframeSeconds);
    source.at("recordingFormat").get_to(value.recordingFormat);
    source.at("recordingBitrateKbps").get_to(value.recordingBitrateKbps);
    source.at("reconnectEnabled").get_to(value.reconnectEnabled);
    source.at("reconnectDelaySeconds").get_to(value.reconnectDelaySeconds);
    source.at("reconnectMaxAttempts").get_to(value.reconnectMaxAttempts);
    source.at("recordingQp").get_to(value.recordingQp);
}

struct OutputConfigureResponse {
};

inline void to_json(nlohmann::json& target, const OutputConfigureResponse& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, OutputConfigureResponse& value) {
    (void)source;
    (void)value;
}

struct VideoConfigureRequest {
    std::int64_t baseWidth{};
    std::int64_t baseHeight{};
    std::int64_t outputWidth{};
    std::int64_t outputHeight{};
    std::int64_t fps{};
    ScaleFilter downscaleFilter{};
};

inline void to_json(nlohmann::json& target, const VideoConfigureRequest& value) {
    target = nlohmann::json{
        {"baseWidth", value.baseWidth},
        {"baseHeight", value.baseHeight},
        {"outputWidth", value.outputWidth},
        {"outputHeight", value.outputHeight},
        {"fps", value.fps},
        {"downscaleFilter", value.downscaleFilter}
    };
}

inline void from_json(const nlohmann::json& source, VideoConfigureRequest& value) {
    source.at("baseWidth").get_to(value.baseWidth);
    source.at("baseHeight").get_to(value.baseHeight);
    source.at("outputWidth").get_to(value.outputWidth);
    source.at("outputHeight").get_to(value.outputHeight);
    source.at("fps").get_to(value.fps);
    source.at("downscaleFilter").get_to(value.downscaleFilter);
}

struct VideoConfigureResponse {
    std::int64_t canvasWidth{};
    std::int64_t canvasHeight{};
    bool previewReset{};
};

inline void to_json(nlohmann::json& target, const VideoConfigureResponse& value) {
    target = nlohmann::json{
        {"canvasWidth", value.canvasWidth},
        {"canvasHeight", value.canvasHeight},
        {"previewReset", value.previewReset}
    };
}

inline void from_json(const nlohmann::json& source, VideoConfigureResponse& value) {
    source.at("canvasWidth").get_to(value.canvasWidth);
    source.at("canvasHeight").get_to(value.canvasHeight);
    source.at("previewReset").get_to(value.previewReset);
}

struct PreviewStartSharedRequest {
};

inline void to_json(nlohmann::json& target, const PreviewStartSharedRequest& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, PreviewStartSharedRequest& value) {
    (void)source;
    (void)value;
}

struct PreviewStartSharedResponse {
    std::int64_t width{};
    std::int64_t height{};
    std::string pixelFormat{};
    nlohmann::json handles{};
};

inline void to_json(nlohmann::json& target, const PreviewStartSharedResponse& value) {
    target = nlohmann::json{
        {"width", value.width},
        {"height", value.height},
        {"pixelFormat", value.pixelFormat},
        {"handles", value.handles}
    };
}

inline void from_json(const nlohmann::json& source, PreviewStartSharedResponse& value) {
    source.at("width").get_to(value.width);
    source.at("height").get_to(value.height);
    source.at("pixelFormat").get_to(value.pixelFormat);
    source.at("handles").get_to(value.handles);
}

struct PreviewStopSharedRequest {
};

inline void to_json(nlohmann::json& target, const PreviewStopSharedRequest& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, PreviewStopSharedRequest& value) {
    (void)source;
    (void)value;
}

struct PreviewStopSharedResponse {
};

inline void to_json(nlohmann::json& target, const PreviewStopSharedResponse& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, PreviewStopSharedResponse& value) {
    (void)source;
    (void)value;
}

struct StreamStartMultiRequest {
    std::int64_t bitrateKbps{};
    std::vector<StreamDestination> destinations{};
};

inline void to_json(nlohmann::json& target, const StreamStartMultiRequest& value) {
    target = nlohmann::json{
        {"bitrateKbps", value.bitrateKbps},
        {"destinations", value.destinations}
    };
}

inline void from_json(const nlohmann::json& source, StreamStartMultiRequest& value) {
    source.at("bitrateKbps").get_to(value.bitrateKbps);
    source.at("destinations").get_to(value.destinations);
}

struct StreamStartMultiResponse {
};

inline void to_json(nlohmann::json& target, const StreamStartMultiResponse& value) {
    (void)value;
    target = nlohmann::json::object();
}

inline void from_json(const nlohmann::json& source, StreamStartMultiResponse& value) {
    (void)source;
    (void)value;
}

namespace CommandNames {
inline constexpr std::string_view SystemPing = "System.Ping";
inline constexpr std::string_view SystemGetInfo = "System.GetInfo";
inline constexpr std::string_view SystemShutdown = "System.Shutdown";
inline constexpr std::string_view SceneList = "Scene.List";
inline constexpr std::string_view SceneCreate = "Scene.Create";
inline constexpr std::string_view SceneRemove = "Scene.Remove";
inline constexpr std::string_view SceneActivate = "Scene.Activate";
inline constexpr std::string_view SceneRename = "Scene.Rename";
inline constexpr std::string_view SceneSetOrder = "Scene.SetOrder";
inline constexpr std::string_view SourceAdd = "Source.Add";
inline constexpr std::string_view SourceRename = "Source.Rename";
inline constexpr std::string_view SourceRemove = "Source.Remove";
inline constexpr std::string_view StreamStart = "Stream.Start";
inline constexpr std::string_view StreamStop = "Stream.Stop";
inline constexpr std::string_view RecordingStart = "Recording.Start";
inline constexpr std::string_view RecordingStop = "Recording.Stop";
inline constexpr std::string_view AudioList = "Audio.List";
inline constexpr std::string_view AudioSetVolume = "Audio.SetVolume";
inline constexpr std::string_view AudioSetMuted = "Audio.SetMuted";
inline constexpr std::string_view AudioListDevices = "Audio.ListDevices";
inline constexpr std::string_view AudioSetDevice = "Audio.SetDevice";
inline constexpr std::string_view PreviewGetInfo = "Preview.GetInfo";
inline constexpr std::string_view SourceList = "Source.List";
inline constexpr std::string_view SourceGetProperties = "Source.GetProperties";
inline constexpr std::string_view SourceSetProperties = "Source.SetProperties";
inline constexpr std::string_view SourceSetFlags = "Source.SetFlags";
inline constexpr std::string_view PreviewStart = "Preview.Start";
inline constexpr std::string_view PreviewStop = "Preview.Stop";
inline constexpr std::string_view SourceGetLayout = "Source.GetLayout";
inline constexpr std::string_view SourceSetGeometry = "Source.SetGeometry";
inline constexpr std::string_view AudioSetMonitoring = "Audio.SetMonitoring";
inline constexpr std::string_view AudioGetFilters = "Audio.GetFilters";
inline constexpr std::string_view AudioSetFilter = "Audio.SetFilter";
inline constexpr std::string_view SceneGetTransition = "Scene.GetTransition";
inline constexpr std::string_view SceneSetTransition = "Scene.SetTransition";
inline constexpr std::string_view AudioSetSyncOffset = "Audio.SetSyncOffset";
inline constexpr std::string_view SourceSetOrder = "Source.SetOrder";
inline constexpr std::string_view OutputConfigure = "Output.Configure";
inline constexpr std::string_view VideoConfigure = "Video.Configure";
inline constexpr std::string_view PreviewStartShared = "Preview.StartShared";
inline constexpr std::string_view PreviewStopShared = "Preview.StopShared";
inline constexpr std::string_view StreamStartMulti = "Stream.StartMulti";
}

namespace EventNames {
inline constexpr std::string_view StatsUpdated = "Stats.Updated";
inline constexpr std::string_view StreamStateChanged = "Stream.StateChanged";
inline constexpr std::string_view SceneListChanged = "Scene.ListChanged";
inline constexpr std::string_view AudioLevelsUpdated = "Audio.LevelsUpdated";
inline constexpr std::string_view StreamDestinationsChanged = "Stream.DestinationsChanged";
}

}
