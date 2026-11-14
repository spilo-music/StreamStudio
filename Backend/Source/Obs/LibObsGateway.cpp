#include "StreamStudio/Obs/LibObsGateway.hpp"

#include <algorithm>
#include <array>
#include <cstdarg>
#include <cstdio>
#include <cstdlib>
#include <filesystem>
#include <atomic>
#include <chrono>
#include <cmath>
#include <future>
#include <map>
#include <memory>
#include <mutex>
#include <set>
#include <string>
#include <string_view>
#include <vector>

#include <obs.h>
#include <util/platform.h>
#include <graphics/matrix4.h>
#include <graphics/vec3.h>

#include "StreamStudio/Audio/AudioFilterCatalog.hpp"
#include "StreamStudio/Scenes/SceneNesting.hpp"
#include "StreamStudio/Sources/NativeValueCodec.hpp"
#include "StreamStudio/Utilities/WindowsStrings.hpp"
#include <windows.h>

namespace StreamStudio {

namespace {

template <typename T, void (*Release)(T*)>
struct ObsDeleter {
    void operator()(T* pointer) const {
        if (pointer != nullptr) {
            Release(pointer);
        }
    }
};

using DataPtr = std::unique_ptr<obs_data_t, ObsDeleter<obs_data_t, obs_data_release>>;
using SourcePtr = std::unique_ptr<obs_source_t, ObsDeleter<obs_source_t, obs_source_release>>;
using ScenePtr = std::unique_ptr<obs_scene_t, ObsDeleter<obs_scene_t, obs_scene_release>>;
using OutputPtr = std::unique_ptr<obs_output_t, ObsDeleter<obs_output_t, obs_output_release>>;
using EncoderPtr = std::unique_ptr<obs_encoder_t, ObsDeleter<obs_encoder_t, obs_encoder_release>>;
using PropertiesPtr = std::unique_ptr<obs_properties_t, ObsDeleter<obs_properties_t, obs_properties_destroy>>;
using ServicePtr = std::unique_ptr<obs_service_t, ObsDeleter<obs_service_t, obs_service_release>>;

class LevelMeter {
public:
    explicit LevelMeter(obs_source_t* source) : volmeter_(obs_volmeter_create(OBS_FADER_LOG)) {
        if (volmeter_ != nullptr) {
            obs_volmeter_add_callback(volmeter_, &LevelMeter::HandleLevels, this);
            obs_volmeter_attach_source(volmeter_, source);
        }
    }

    ~LevelMeter() {
        if (volmeter_ != nullptr) {
            obs_volmeter_remove_callback(volmeter_, &LevelMeter::HandleLevels, this);
            obs_volmeter_destroy(volmeter_);
        }
    }

    LevelMeter(const LevelMeter&) = delete;
    LevelMeter& operator=(const LevelMeter&) = delete;

    double PeakDb() const {
        return peakDb_.load();
    }

    double RmsDb() const {
        return rmsDb_.load();
    }

private:
    static void HandleLevels(void* context, const float magnitude[MAX_AUDIO_CHANNELS],
                             const float peak[MAX_AUDIO_CHANNELS], const float[MAX_AUDIO_CHANNELS]) {
        auto* self = static_cast<LevelMeter*>(context);
        const int channels = std::max(1, static_cast<int>(obs_volmeter_get_nr_channels(self->volmeter_)));
        float loudestPeak = -100.0F;
        float loudestMagnitude = -100.0F;
        for (int channel = 0; channel < channels && channel < MAX_AUDIO_CHANNELS; ++channel) {
            loudestPeak = std::max(loudestPeak, peak[channel]);
            loudestMagnitude = std::max(loudestMagnitude, magnitude[channel]);
        }
        self->peakDb_.store(std::clamp(static_cast<double>(loudestPeak), -100.0, 0.0));
        self->rmsDb_.store(std::clamp(static_cast<double>(loudestMagnitude), -100.0, 0.0));
    }

    obs_volmeter_t* volmeter_{nullptr};
    std::atomic<double> peakDb_{-100.0};
    std::atomic<double> rmsDb_{-100.0};
};

struct DestinationContext {
    void* implementation{nullptr};
    std::string id;
};

struct DestinationOutput {
    std::unique_ptr<DestinationContext> context;
    ServicePtr service;
    OutputPtr output;
};

struct OutputPipeline {
    OutputPtr output;
    EncoderPtr videoEncoder;
    EncoderPtr audioEncoder;
    ServicePtr service;
    std::vector<DestinationOutput> destinations;
};

constexpr std::array<const char*, 14> RuntimePlugins = {
    "obs-browser",
    "image-source", "obs-ffmpeg", "obs-filters",    "obs-nvenc",       "obs-outputs",
    "obs-text",     "obs-transitions", "obs-x264", "rtmp-services",   "text-freetype2",
    "win-capture",  "win-dshow",       "win-wasapi"};

std::filesystem::path ExecutableDirectory() {
    wchar_t buffer[MAX_PATH * 2]{};
    const DWORD length = GetModuleFileNameW(nullptr, buffer, static_cast<DWORD>(std::size(buffer)));
    return std::filesystem::path(std::wstring(buffer, length)).parent_path();
}

void ForwardObsLog(int level, const char* format, va_list arguments, void*) {
    if (level > LOG_INFO) {
        return;
    }
    char line[4096];
    std::vsnprintf(line, sizeof(line), format, arguments);
    std::printf("[obs] %s\n", line);
    std::fflush(stdout);
}

class StartupClock {
public:
    void Mark(const char* label) {
        const auto now = std::chrono::steady_clock::now();
        const auto step = std::chrono::duration_cast<std::chrono::milliseconds>(now - last_).count();
        const auto total = std::chrono::duration_cast<std::chrono::milliseconds>(now - first_).count();
        std::printf("[startup] %-28s %5lld ms (total %5lld ms)\n", label, static_cast<long long>(step),
                    static_cast<long long>(total));
        std::fflush(stdout);
        last_ = now;
    }

private:
    std::chrono::steady_clock::time_point first_{std::chrono::steady_clock::now()};
    std::chrono::steady_clock::time_point last_{first_};
};

bool LoadPlugin(const std::filesystem::path& root, const std::string& name) {
    const std::string binary = PathToUtf8(root / "core" / name / name);
    const std::string data = PathToUtf8(root / "core" / name / "data");
    obs_module_t* module = nullptr;
    if (obs_open_module(&module, binary.c_str(), data.c_str()) != MODULE_SUCCESS) {
        return false;
    }
    return obs_init_module(module);
}

void HandleOutputStop(void* context, calldata_t* parameters);

obs_scale_type ToObsScale(Protocol::ScaleFilter filter) {
    switch (filter) {
        case Protocol::ScaleFilter::Bilinear:
            return OBS_SCALE_BILINEAR;
        case Protocol::ScaleFilter::Lanczos:
            return OBS_SCALE_LANCZOS;
        case Protocol::ScaleFilter::Area:
            return OBS_SCALE_AREA;
        case Protocol::ScaleFilter::Bicubic:
            break;
    }
    return OBS_SCALE_BICUBIC;
}

const char* EncoderIdentifier(Protocol::VideoEncoder encoder) {
    switch (encoder) {
        case Protocol::VideoEncoder::X264:
            return "obs_x264";
        case Protocol::VideoEncoder::Nvenc:
            return "jim_nvenc";
        case Protocol::VideoEncoder::Amf:
            return "h264_texture_amf";
        case Protocol::VideoEncoder::Auto:
            break;
    }
    return "";
}

DataPtr OutputEncoderSettings(const std::string& encoderId, int bitrateKbps, int keyframeSeconds, int qp) {
    DataPtr settings(obs_data_create());
    if (qp > 0) {
        if (encoderId == "obs_x264") {
            obs_data_set_string(settings.get(), "rate_control", "CRF");
            obs_data_set_int(settings.get(), "crf", qp);
        } else {
            obs_data_set_string(settings.get(), "rate_control", "CQP");
            obs_data_set_int(settings.get(), "cqp", qp);
        }
    } else {
        obs_data_set_string(settings.get(), "rate_control", "CBR");
        obs_data_set_int(settings.get(), "bitrate", bitrateKbps);
    }
    obs_data_set_int(settings.get(), "keyint_sec", keyframeSeconds);
    obs_data_set_string(settings.get(), "profile", "high");
    if (encoderId == "obs_x264") {
        if (qp == 0) {
            obs_data_set_int(settings.get(), "buffer_size", bitrateKbps);
        }
        obs_data_set_string(settings.get(), "preset", "veryfast");
    } else if (encoderId == "h264_texture_amf") {
        obs_data_set_string(settings.get(), "preset", qp > 0 ? "quality" : "balanced");
        obs_data_set_int(settings.get(), "bf", 2);
    } else {
        obs_data_set_string(settings.get(), "preset2", "p5");
        obs_data_set_string(settings.get(), "tune", "hq");
        obs_data_set_int(settings.get(), "bf", 2);
    }
    return settings;
}

std::vector<std::string> EncoderCandidates(const OutputConfiguration& configuration) {
    if (configuration.encoder == Protocol::VideoEncoder::Auto) {
        return {"jim_nvenc", "h264_texture_amf", "obs_x264"};
    }
    return {EncoderIdentifier(configuration.encoder)};
}

EncoderPtr CreateOutputEncoder(const OutputConfiguration& configuration, const VideoConfiguration& video,
                               const obs_video_info& info, int bitrateKbps, int qp, std::size_t attempt,
                               std::string& used) {
    const std::vector<std::string> candidates = EncoderCandidates(configuration);
    for (std::size_t index = attempt; index < candidates.size(); ++index) {
        const std::string& candidate = candidates[index];
        DataPtr settings = OutputEncoderSettings(candidate, bitrateKbps, configuration.keyframeSeconds, qp);
        EncoderPtr encoder(obs_video_encoder_create(candidate.c_str(), "VideoEncoder", settings.get(), nullptr));
        if (!encoder) {
            continue;
        }
        obs_encoder_set_video(encoder.get(), obs_get_video());
        if (static_cast<std::uint32_t>(video.outputWidth) != info.base_width ||
            static_cast<std::uint32_t>(video.outputHeight) != info.base_height) {
            obs_encoder_set_scaled_size(encoder.get(), static_cast<std::uint32_t>(video.outputWidth),
                                        static_cast<std::uint32_t>(video.outputHeight));
            obs_encoder_set_gpu_scale_type(encoder.get(), ToObsScale(video.downscaleFilter));
        }
        used = candidate;
        return encoder;
    }
    return nullptr;
}

}

namespace {

bool CollectNestedScene(obs_scene_t*, obs_sceneitem_t* item, void* context) {
    auto* names = static_cast<std::vector<std::string>*>(context);
    obs_source_t* source = obs_sceneitem_get_source(item);
    if (source != nullptr && obs_scene_from_source(source) != nullptr) {
        names->push_back(obs_source_get_name(source));
    }
    return true;
}

bool CollectAudioItem(obs_scene_t*, obs_sceneitem_t* item, void* context) {
    auto* list = static_cast<std::vector<obs_source_t*>*>(context);
    obs_source_t* source = obs_sceneitem_get_source(item);
    thread_local int depth = 0;
    if (source != nullptr && depth < 8) {
        if (obs_scene_t* nested = obs_scene_from_source(source)) {
            ++depth;
            obs_scene_enum_items(nested, &CollectAudioItem, list);
            --depth;
            return true;
        }
    }
    if (source != nullptr && (obs_source_get_output_flags(source) & OBS_SOURCE_AUDIO) != 0 &&
        std::find(list->begin(), list->end(), source) == list->end()) {
        list->push_back(source);
    }
    return true;
}

struct SceneMeter {
    obs_source_t* source{nullptr};
    std::unique_ptr<LevelMeter> meter;
};

}

struct LibObsGateway::Implementation {
    mutable std::mutex mutex;
    bool started{false};
    std::map<std::string, ScenePtr> scenes;
    std::vector<std::string> sceneOrder;
    std::string activeScene;
    std::map<std::string, SourcePtr> audioSources;
    std::map<std::string, std::unique_ptr<LevelMeter>> levelMeters;
    std::map<std::string, std::string> audioDeviceIds;
    std::map<std::string, SceneMeter> sceneMeters;
    std::map<std::string, std::map<std::string, Protocol::AudioFilterInfo>> filterStates;
    std::map<std::string, std::map<std::string, SourcePtr>> filterSources;
    SourcePtr transition;
    std::string transitionKind{"cut"};
    int transitionMs{300};
    bool outputIsTransition{false};

    static const char* TransitionId(const std::string& kind) {
        if (kind == "fade") {
            return "fade_transition";
        }
        if (kind == "slide") {
            return "slide_transition";
        }
        if (kind == "swipe") {
            return "swipe_transition";
        }
        return nullptr;
    }

    void ApplyTransitionSize() {
        if (!transition) {
            return;
        }
        obs_video_info video{};
        obs_get_video_info(&video);
        obs_transition_set_size(transition.get(), video.base_width, video.base_height);
    }

    obs_source_t* EnsureTransition() {
        const char* id = TransitionId(transitionKind);
        if (id == nullptr) {
            return nullptr;
        }
        if (!transition) {
            transition.reset(obs_source_create_private(id, transitionKind.c_str(), nullptr));
            ApplyTransitionSize();
        }
        return transition.get();
    }

    void DropTransition() {
        if (transition) {
            obs_transition_clear(transition.get());
        }
        outputIsTransition = false;
    }

    std::vector<obs_source_t*> SceneAudioSources() const {
        std::vector<obs_source_t*> found;
        const auto scene = scenes.find(activeScene);
        if (scene != scenes.end()) {
            obs_scene_enum_items(scene->second.get(), &CollectAudioItem, &found);
        }
        found.erase(std::remove_if(found.begin(), found.end(),
                                   [this](obs_source_t* source) {
                                       return audioSources.find(obs_source_get_name(source)) != audioSources.end();
                                   }),
                    found.end());
        return found;
    }

    obs_source_t* FindAudioSource(const std::string& name) const {
        const auto global = audioSources.find(name);
        if (global != audioSources.end()) {
            return global->second.get();
        }
        for (obs_source_t* source : SceneAudioSources()) {
            if (name == obs_source_get_name(source)) {
                return source;
            }
        }
        return nullptr;
    }

    void SyncSceneAudio() {
        std::set<std::string> present;
        for (obs_source_t* source : SceneAudioSources()) {
            const std::string name = obs_source_get_name(source);
            present.insert(name);
            auto existing = sceneMeters.find(name);
            if (existing == sceneMeters.end() || existing->second.source != source) {
                SceneMeter entry;
                entry.source = source;
                entry.meter = std::make_unique<LevelMeter>(source);
                sceneMeters[name] = std::move(entry);
            }
        }
        for (auto it = sceneMeters.begin(); it != sceneMeters.end();) {
            if (present.find(it->first) == present.end()) {
                it = sceneMeters.erase(it);
            } else {
                ++it;
            }
        }
    }

    OutputPipeline stream;
    OutputPipeline recording;
    std::mutex previewMutex;
    PreviewFrameHandler previewHandler;
    int previewWidth{0};
    int previewHeight{0};
    std::uint64_t previewIntervalNs{0};
    std::uint64_t lastPreviewTimestamp{0};
    bool previewRunning{false};
    bool previewEncoded{false};
    obs_encoder_t* previewEncoderRaw{nullptr};
    std::vector<std::uint8_t> previewHeaders;
    OutputPtr previewOutput;
    EncoderPtr previewEncoder;
    std::mutex eventMutex;
    StreamEventHandler eventHandler;
    SharedTexturePreview sharedPreview;
    std::atomic<bool> stopRequested{false};
    OutputConfiguration outputConfiguration;
    VideoConfiguration videoConfiguration;
    int previewRequestedWidth{0};
    int previewRequestedFps{0};

    DataPtr MakeData() const {
        return DataPtr(obs_data_create());
    }

    Status BuildPipeline(OutputPipeline& pipeline, const char* outputId, const char* name, int bitrateKbps,
                         obs_data_t* outputSettings, ServicePtr service, std::size_t attempt, int qp = 0) {
        pipeline.output.reset(obs_output_create(outputId, name, outputSettings, nullptr));
        if (!pipeline.output) {
            return Fail(Protocol::ErrorCode::ObsFailure, std::string("output unavailable: ") + outputId);
        }
        obs_video_info info{};
        obs_get_video_info(&info);
        std::string usedEncoder;
        pipeline.videoEncoder = CreateOutputEncoder(outputConfiguration, videoConfiguration, info, bitrateKbps, qp, attempt, usedEncoder);
        if (pipeline.videoEncoder) {
            std::printf("[output] using the %s encoder at %dx%d\n", usedEncoder.c_str(), videoConfiguration.outputWidth,
                        videoConfiguration.outputHeight);
            std::fflush(stdout);
        }
        DataPtr audioSettings = MakeData();
        obs_data_set_int(audioSettings.get(), "bitrate", outputConfiguration.audioBitrateKbps);
        pipeline.audioEncoder.reset(
            obs_audio_encoder_create("ffmpeg_aac", "AudioEncoder", audioSettings.get(), 0, nullptr));
        if (!pipeline.videoEncoder || !pipeline.audioEncoder) {
            return Fail(Protocol::ErrorCode::ObsFailure, "encoders unavailable");
        }
        obs_encoder_set_audio(pipeline.audioEncoder.get(), obs_get_audio());
        obs_output_set_video_encoder(pipeline.output.get(), pipeline.videoEncoder.get());
        obs_output_set_audio_encoder(pipeline.output.get(), pipeline.audioEncoder.get(), 0);
        if (service) {
            pipeline.service = std::move(service);
            obs_output_set_service(pipeline.output.get(), pipeline.service.get());
        }
        return {};
    }

    void Reset(OutputPipeline& pipeline) {
        pipeline.destinations.clear();
        pipeline.output.reset();
        pipeline.videoEncoder.reset();
        pipeline.audioEncoder.reset();
        pipeline.service.reset();
    }
};

namespace {

void EmitStreamEvent(void* context, StreamEventKind kind, bool requested, bool retriesExhausted,
                     const std::string& reason) {
    auto* destination = static_cast<DestinationContext*>(context);
    auto* implementation = static_cast<LibObsGateway::Implementation*>(destination->implementation);
    StreamEventHandler handler;
    {
        std::lock_guard lock(implementation->eventMutex);
        handler = implementation->eventHandler;
    }
    if (handler) {
        handler(StreamDestinationEvent{destination->id, kind, requested, retriesExhausted, reason});
    }
}

void HandleOutputStart(void* context, calldata_t*) {
    EmitStreamEvent(context, StreamEventKind::Started, false, true, "");
}

void HandleOutputStop(void* context, calldata_t* parameters) {
    auto* destination = static_cast<DestinationContext*>(context);
    auto* implementation = static_cast<LibObsGateway::Implementation*>(destination->implementation);
    const long long code = calldata_int(parameters, "code");
    const bool requested = implementation->stopRequested.load() || code == OBS_OUTPUT_SUCCESS;
    const bool retriable = code == OBS_OUTPUT_CONNECT_FAILED || code == OBS_OUTPUT_DISCONNECTED;
    EmitStreamEvent(context, StreamEventKind::Stopped, requested, !retriable,
                   "output stopped with code " + std::to_string(code));
}

void HandleOutputReconnect(void* context, calldata_t*) {
    EmitStreamEvent(context, StreamEventKind::Reconnecting, false, true, "");
}

void HandleOutputReconnectSuccess(void* context, calldata_t*) {
    EmitStreamEvent(context, StreamEventKind::Reconnected, false, true, "");
}

}

namespace {

void HandlePreviewFrame(void* context, video_data* frame) {
    auto* implementation = static_cast<LibObsGateway::Implementation*>(context);
    PreviewFrameHandler handler;
    int width = 0;
    int height = 0;
    {
        std::lock_guard lock(implementation->previewMutex);
        if (!implementation->previewRunning) {
            return;
        }
        if (implementation->lastPreviewTimestamp != 0 &&
            frame->timestamp - implementation->lastPreviewTimestamp < implementation->previewIntervalNs) {
            return;
        }
        implementation->lastPreviewTimestamp = frame->timestamp;
        handler = implementation->previewHandler;
        width = implementation->previewWidth;
        height = implementation->previewHeight;
    }
    if (handler && frame->data[0] != nullptr) {
        const std::size_t stride = frame->linesize[0];
        handler(PreviewFrame{PreviewFrameKind::RawRgba, width, height, stride, frame->data[0],
                             stride * static_cast<std::size_t>(height), false, 0});
    }
}

}

namespace {

struct PreviewOutputContext {
    obs_output_t* output{nullptr};
    LibObsGateway::Implementation* implementation{nullptr};
};

void* PreviewOutputCreate(obs_data_t* settings, obs_output_t* output) {
    auto* context = new PreviewOutputContext;
    context->output = output;
    context->implementation = reinterpret_cast<LibObsGateway::Implementation*>(
        static_cast<std::uintptr_t>(obs_data_get_int(settings, "context")));
    return context;
}

void PreviewOutputDestroy(void* data) {
    delete static_cast<PreviewOutputContext*>(data);
}

bool PreviewOutputStart(void* data) {
    auto* context = static_cast<PreviewOutputContext*>(data);
    return obs_output_can_begin_data_capture(context->output, 0) &&
           obs_output_initialize_encoders(context->output, 0) && obs_output_begin_data_capture(context->output, 0);
}

void PreviewOutputStop(void* data, std::uint64_t) {
    obs_output_end_data_capture(static_cast<PreviewOutputContext*>(data)->output);
}

void PreviewOutputPacket(void* data, encoder_packet* packet) {
    auto* context = static_cast<PreviewOutputContext*>(data);
    if (packet->type != OBS_ENCODER_VIDEO || packet->size == 0) {
        return;
    }
    auto* implementation = context->implementation;
    PreviewFrameHandler handler;
    int width = 0;
    int height = 0;
    std::vector<std::uint8_t> headers;
    {
        std::lock_guard lock(implementation->previewMutex);
        if (!implementation->previewRunning) {
            return;
        }
        handler = implementation->previewHandler;
        width = implementation->previewWidth;
        height = implementation->previewHeight;
        if (packet->keyframe) {
            if (implementation->previewHeaders.empty() && implementation->previewEncoderRaw != nullptr) {
                std::uint8_t* extra = nullptr;
                std::size_t extraSize = 0;
                if (obs_encoder_get_extra_data(implementation->previewEncoderRaw, &extra, &extraSize) && extra != nullptr) {
                    implementation->previewHeaders.assign(extra, extra + extraSize);
                }
            }
            headers = implementation->previewHeaders;
        }
    }
    if (!handler) {
        return;
    }
    std::vector<std::uint8_t> combined;
    const std::uint8_t* bytes = packet->data;
    std::size_t size = packet->size;
    if (!headers.empty()) {
        combined.reserve(headers.size() + packet->size);
        combined.insert(combined.end(), headers.begin(), headers.end());
        combined.insert(combined.end(), packet->data, packet->data + packet->size);
        bytes = combined.data();
        size = combined.size();
    }
    const std::int64_t timebaseDen = packet->timebase_den == 0 ? 1 : packet->timebase_den;
    const std::int64_t timestampUs = packet->pts * 1'000'000 * packet->timebase_num / timebaseDen;
    handler(PreviewFrame{PreviewFrameKind::H264, width, height, 0, bytes, size, packet->keyframe, timestampUs});
}

void RegisterPreviewOutput() {
    static std::once_flag registered;
    std::call_once(registered, [] {
        obs_output_info info{};
        info.id = "streamstudio_preview";
        info.flags = OBS_OUTPUT_VIDEO | OBS_OUTPUT_ENCODED;
        info.get_name = [](void*) { return "StreamStudio preview"; };
        info.create = &PreviewOutputCreate;
        info.destroy = &PreviewOutputDestroy;
        info.start = &PreviewOutputStart;
        info.stop = &PreviewOutputStop;
        info.encoded_packet = &PreviewOutputPacket;
        info.encoded_video_codecs = "h264";
        obs_register_output(&info);
    });
}

DataPtr PreviewEncoderSettings(const std::string& encoderId, int bitrate) {
    DataPtr settings(obs_data_create());
    obs_data_set_string(settings.get(), "rate_control", "CBR");
    obs_data_set_int(settings.get(), "bitrate", bitrate);
    obs_data_set_int(settings.get(), "keyint_sec", 1);
    obs_data_set_string(settings.get(), "profile", "main");
    if (encoderId == "obs_x264") {
        obs_data_set_int(settings.get(), "buffer_size", bitrate);
        obs_data_set_string(settings.get(), "preset", "ultrafast");
        obs_data_set_string(settings.get(), "tune", "zerolatency");
        obs_data_set_string(settings.get(), "x264opts", "threads=2");
    } else if (encoderId == "h264_texture_amf") {
        obs_data_set_string(settings.get(), "preset", "speed");
        obs_data_set_int(settings.get(), "bf", 0);
    } else {
        obs_data_set_string(settings.get(), "preset2", "p3");
        obs_data_set_string(settings.get(), "tune", "ll");
        obs_data_set_int(settings.get(), "bf", 0);
    }
    return settings;
}

bool TryStartEncodedPreview(LibObsGateway::Implementation& implementation, const std::string& encoderId, int width,
                            int height, int framesPerSecond, const obs_video_info& info) {
    const int bitrate = std::clamp(
        static_cast<int>(static_cast<double>(width) * height * framesPerSecond * 0.16 / 1000.0), 2500, 40000);
    DataPtr encoderSettings = PreviewEncoderSettings(encoderId, bitrate);
    EncoderPtr encoder(obs_video_encoder_create(encoderId.c_str(), "PreviewEncoder", encoderSettings.get(), nullptr));
    if (!encoder) {
        return false;
    }
    obs_encoder_set_video(encoder.get(), obs_get_video());
    obs_encoder_set_scaled_size(encoder.get(), static_cast<std::uint32_t>(width), static_cast<std::uint32_t>(height));
    const int baseFramesPerSecond = static_cast<int>(info.fps_num / std::max<std::uint32_t>(1, info.fps_den));
    if (framesPerSecond < baseFramesPerSecond) {
        obs_encoder_set_frame_rate_divisor(
            encoder.get(), static_cast<std::uint32_t>(std::max(
                               1.0, std::round(static_cast<double>(baseFramesPerSecond) / framesPerSecond))));
    }

    RegisterPreviewOutput();
    DataPtr outputSettings(obs_data_create());
    obs_data_set_int(outputSettings.get(), "context",
                     static_cast<long long>(reinterpret_cast<std::uintptr_t>(&implementation)));
    OutputPtr output(obs_output_create("streamstudio_preview", "PreviewOutput", outputSettings.get(), nullptr));
    if (!output) {
        return false;
    }
    obs_output_set_video_encoder(output.get(), encoder.get());
    {
        std::lock_guard lock(implementation.previewMutex);
        implementation.previewWidth = width;
        implementation.previewHeight = height;
        implementation.previewHeaders.clear();
        implementation.previewEncoderRaw = encoder.get();
        implementation.previewRunning = true;
    }
    if (!obs_output_start(output.get())) {
        std::lock_guard lock(implementation.previewMutex);
        implementation.previewRunning = false;
        implementation.previewEncoderRaw = nullptr;
        return false;
    }
    implementation.previewEncoder = std::move(encoder);
    implementation.previewOutput = std::move(output);
    implementation.previewEncoded = true;
    return true;
}

bool StartEncodedPreview(LibObsGateway::Implementation& implementation, int width, int height, int framesPerSecond,
                         const obs_video_info& info) {
    constexpr int SoftwareMaximumWidth = 1600;
    const char* forced = std::getenv("STREAMSTUDIO_PREVIEW_ENCODER");
    const std::vector<const char*> candidates = forced != nullptr && forced[0] != 0
        ? std::vector<const char*>{forced}
        : std::vector<const char*>{"jim_nvenc", "obs_x264", "h264_texture_amf"};
    for (const char* encoderId : candidates) {
        int encodedWidth = width;
        int encodedHeight = height;
        if (std::string(encoderId) == "obs_x264" && width > SoftwareMaximumWidth) {
            encodedWidth = SoftwareMaximumWidth;
            encodedHeight = std::max(2, static_cast<int>(static_cast<std::int64_t>(height) * SoftwareMaximumWidth / width) & ~1);
        }
        if (TryStartEncodedPreview(implementation, encoderId, encodedWidth, encodedHeight, framesPerSecond, info)) {
            std::printf("[preview] using the %s encoder\n", encoderId);
            std::fflush(stdout);
            return true;
        }
    }
    return false;
}

}

LibObsGateway::LibObsGateway() : implementation_(std::make_unique<Implementation>()) {}

LibObsGateway::~LibObsGateway() {
    Shutdown();
}

Status LibObsGateway::Initialize(const ObsSettings& settings) {
    std::lock_guard lock(implementation_->mutex);
    const std::filesystem::path executableDirectory = ExecutableDirectory();
    SetCurrentDirectoryW(executableDirectory.c_str());
    const std::filesystem::path runtimeRoot =
        settings.dataPath.empty() ? (executableDirectory / ".." / "..").lexically_normal()
                                  : settings.dataPath.parent_path();
    StartupClock clock;
    base_set_log_handler(&ForwardObsLog, nullptr);
    if (!obs_startup("en-US", nullptr, nullptr)) {
        return Fail(Protocol::ErrorCode::ObsFailure, "obs_startup failed");
    }
    implementation_->started = true;
    clock.Mark("obs_startup");

    obs_video_info videoInfo{};
    videoInfo.graphics_module = "libobs-d3d11";
    videoInfo.fps_num = settings.framesPerSecond;
    videoInfo.fps_den = 1;
    videoInfo.base_width = settings.width;
    videoInfo.base_height = settings.height;
    videoInfo.output_width = settings.width;
    videoInfo.output_height = settings.height;
    videoInfo.output_format = VIDEO_FORMAT_NV12;
    videoInfo.adapter = 0;
    videoInfo.gpu_conversion = true;
    videoInfo.colorspace = VIDEO_CS_709;
    videoInfo.range = VIDEO_RANGE_PARTIAL;
    videoInfo.scale_type = OBS_SCALE_BICUBIC;
    if (obs_reset_video(&videoInfo) != OBS_VIDEO_SUCCESS) {
        return Fail(Protocol::ErrorCode::ObsFailure, "obs_reset_video failed");
    }
    clock.Mark("obs_reset_video");

    implementation_->videoConfiguration = VideoConfiguration{
        static_cast<int>(settings.width),  static_cast<int>(settings.height),
        static_cast<int>(settings.width),  static_cast<int>(settings.height),
        static_cast<int>(settings.framesPerSecond), Protocol::ScaleFilter::Bicubic};
    obs_audio_info audioInfo{};
    audioInfo.samples_per_sec = settings.sampleRate;
    audioInfo.speakers = SPEAKERS_STEREO;
    if (!obs_reset_audio(&audioInfo)) {
        return Fail(Protocol::ErrorCode::ObsFailure, "obs_reset_audio failed");
    }
    clock.Mark("obs_reset_audio");

    const std::string coreData = PathToUtf8(runtimeRoot / "data" / "libobs") + "/";
    obs_add_data_path(coreData.c_str());
    std::size_t loadedPlugins = 0;
    for (const char* plugin : RuntimePlugins) {
        if (LoadPlugin(runtimeRoot, plugin)) {
            ++loadedPlugins;
        }
        clock.Mark(plugin);
    }
    if (loadedPlugins == 0) {
        return Fail(Protocol::ErrorCode::ObsFailure, "no OBS plugins could be loaded from " + runtimeRoot.string());
    }
    obs_post_load_modules();
    clock.Mark("obs_post_load_modules");
    obs_set_audio_monitoring_device("Default", "default");
    clock.Mark("audio monitoring device");

    {
        ScenePtr mainScene(obs_scene_create("Main Scene"));
        if (mainScene) {
            obs_set_output_source(0, obs_scene_get_source(mainScene.get()));
            implementation_->scenes["Main Scene"] = std::move(mainScene);
            implementation_->sceneOrder.push_back("Main Scene");
            implementation_->activeScene = "Main Scene";
        }
    }

    clock.Mark("main scene");
    const char* const desktopKind = "wasapi_output_capture";
    const char* const microphoneKind = "wasapi_input_capture";
    DataPtr deviceSettings = implementation_->MakeData();
    obs_data_set_string(deviceSettings.get(), "device_id", "default");
    SourcePtr desktop(obs_source_create(desktopKind, "Desktop Audio", deviceSettings.get(), nullptr));
    clock.Mark("desktop audio source");
    SourcePtr microphone(obs_source_create(microphoneKind, "Microphone", deviceSettings.get(), nullptr));
    clock.Mark("microphone source");
    if (desktop) {
        obs_set_output_source(1, desktop.get());
        implementation_->levelMeters["Desktop Audio"] = std::make_unique<LevelMeter>(desktop.get());
        implementation_->audioSources["Desktop Audio"] = std::move(desktop);
    }
    if (microphone) {
        obs_set_output_source(2, microphone.get());
        implementation_->levelMeters["Microphone"] = std::make_unique<LevelMeter>(microphone.get());
        implementation_->audioSources["Microphone"] = std::move(microphone);
    }
    return {};
}

void LibObsGateway::Shutdown() {
    {
        std::lock_guard lock(implementation_->mutex);
        if (!implementation_->started) {
            return;
        }
    }
    StopPreviewCapture();
    implementation_->sharedPreview.Stop();
    std::lock_guard lock(implementation_->mutex);
    implementation_->Reset(implementation_->stream);
    implementation_->Reset(implementation_->recording);
    for (std::uint32_t channel = 0; channel < 3; ++channel) {
        obs_set_output_source(channel, nullptr);
    }
    implementation_->filterSources.clear();
    implementation_->transition.reset();
    implementation_->sceneMeters.clear();
    implementation_->levelMeters.clear();
    implementation_->audioSources.clear();
    implementation_->scenes.clear();
    obs_shutdown();
    implementation_->started = false;
}

bool LibObsGateway::IsRealObs() const {
    return true;
}

Status LibObsGateway::CreateScene(const std::string& name) {
    std::lock_guard lock(implementation_->mutex);
    if (implementation_->scenes.contains(name)) {
        return Fail(Protocol::ErrorCode::AlreadyExists, "scene already exists: " + name);
    }
    ScenePtr scene(obs_scene_create(name.c_str()));
    if (!scene) {
        return Fail(Protocol::ErrorCode::ObsFailure, "scene creation failed: " + name);
    }
    implementation_->scenes[name] = std::move(scene);
    implementation_->sceneOrder.push_back(name);
    return {};
}

Status LibObsGateway::RemoveScene(const std::string& name) {
    std::lock_guard lock(implementation_->mutex);
    const auto found = implementation_->scenes.find(name);
    if (found == implementation_->scenes.end()) {
        return Fail(Protocol::ErrorCode::NotFound, "scene not found: " + name);
    }
    if (implementation_->activeScene == name) {
        obs_set_output_source(0, nullptr);
        implementation_->DropTransition();
        implementation_->activeScene.clear();
    }
    obs_source_t* removed = obs_scene_get_source(found->second.get());
    for (const auto& [otherName, other] : implementation_->scenes) {
        if (otherName == name) {
            continue;
        }
        obs_sceneitem_t* reference = obs_scene_find_source(other.get(), name.c_str());
        if (reference != nullptr && obs_sceneitem_get_source(reference) == removed) {
            obs_sceneitem_remove(reference);
        }
    }
    obs_source_remove(removed);
    implementation_->scenes.erase(found);
    std::erase(implementation_->sceneOrder, name);
    return {};
}

Status LibObsGateway::RenameScene(const std::string& name, const std::string& newName) {
    std::lock_guard lock(implementation_->mutex);
    const auto found = implementation_->scenes.find(name);
    if (found == implementation_->scenes.end()) {
        return Fail(Protocol::ErrorCode::NotFound, "scene not found: " + name);
    }
    if (name == newName) {
        return {};
    }
    if (implementation_->scenes.contains(newName)) {
        return Fail(Protocol::ErrorCode::AlreadyExists, "scene already exists: " + newName);
    }
    obs_source_set_name(obs_scene_get_source(found->second.get()), newName.c_str());
    auto node = implementation_->scenes.extract(found);
    node.key() = newName;
    implementation_->scenes.insert(std::move(node));
    std::ranges::replace(implementation_->sceneOrder, name, newName);
    if (implementation_->activeScene == name) {
        implementation_->activeScene = newName;
    }
    return {};
}

Status LibObsGateway::ActivateScene(const std::string& name) {
    std::lock_guard lock(implementation_->mutex);
    const auto found = implementation_->scenes.find(name);
    if (found == implementation_->scenes.end()) {
        return Fail(Protocol::ErrorCode::NotFound, "scene not found: " + name);
    }
    obs_source_t* next = obs_scene_get_source(found->second.get());
    const auto previous = implementation_->scenes.find(implementation_->activeScene);
    obs_source_t* transition = previous != implementation_->scenes.end() && implementation_->activeScene != name
                                   ? implementation_->EnsureTransition()
                                   : nullptr;
    if (transition == nullptr) {
        obs_set_output_source(0, next);
        implementation_->DropTransition();
    } else {
        if (!implementation_->outputIsTransition) {
            obs_transition_set(transition, obs_scene_get_source(previous->second.get()));
            obs_set_output_source(0, transition);
            implementation_->outputIsTransition = true;
        }
        obs_transition_start(transition, OBS_TRANSITION_MODE_AUTO,
                             static_cast<std::uint32_t>(implementation_->transitionMs), next);
    }
    implementation_->activeScene = name;
    return {};
}

Status LibObsGateway::SetTransition(const std::string& kind, int durationMs) {
    std::lock_guard lock(implementation_->mutex);
    if (kind != "cut" && Implementation::TransitionId(kind) == nullptr) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "unknown transition: " + kind);
    }
    if (kind != implementation_->transitionKind) {
        const auto active = implementation_->scenes.find(implementation_->activeScene);
        if (implementation_->outputIsTransition && active != implementation_->scenes.end()) {
            obs_set_output_source(0, obs_scene_get_source(active->second.get()));
        }
        implementation_->DropTransition();
        implementation_->transition.reset();
        implementation_->transitionKind = kind;
    }
    implementation_->transitionMs = durationMs;
    return {};
}

Protocol::SceneGetTransitionResponse LibObsGateway::GetTransition() const {
    std::lock_guard lock(implementation_->mutex);
    return Protocol::SceneGetTransitionResponse{implementation_->transitionKind, implementation_->transitionMs};
}

std::vector<Protocol::SceneInfo> LibObsGateway::ListScenes() const {
    std::lock_guard lock(implementation_->mutex);
    std::vector<Protocol::SceneInfo> result;
    for (const auto& name : implementation_->sceneOrder) {
        if (implementation_->scenes.contains(name)) {
            result.push_back(Protocol::SceneInfo{name, name == implementation_->activeScene});
        }
    }
    return result;
}

Status LibObsGateway::ReorderScenes(const std::vector<std::string>& topFirst) {
    std::lock_guard lock(implementation_->mutex);
    if (topFirst.size() != implementation_->scenes.size()) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "the order must list every scene");
    }
    std::set<std::string> seen;
    for (const auto& name : topFirst) {
        if (!implementation_->scenes.contains(name)) {
            return Fail(Protocol::ErrorCode::NotFound, "scene not found: " + name);
        }
        if (!seen.insert(name).second) {
            return Fail(Protocol::ErrorCode::InvalidPayload, "duplicate scene in the order: " + name);
        }
    }
    implementation_->sceneOrder = topFirst;
    return {};
}

Status LibObsGateway::AddSource(const std::string& sceneName, const std::string& sourceName,
                                const std::string& kind) {
    std::lock_guard lock(implementation_->mutex);
    const auto scene = implementation_->scenes.find(sceneName);
    if (scene == implementation_->scenes.end()) {
        return Fail(Protocol::ErrorCode::NotFound, "scene not found: " + sceneName);
    }
    if (obs_scene_find_source(scene->second.get(), sourceName.c_str()) != nullptr) {
        return Fail(Protocol::ErrorCode::AlreadyExists, "source already exists: " + sourceName);
    }
    if (kind == SceneSourceKind) {
        const auto target = implementation_->scenes.find(sourceName);
        if (target == implementation_->scenes.end()) {
            return Fail(Protocol::ErrorCode::NotFound, "scene not found: " + sourceName);
        }
        const auto nested = [this](const std::string& name) {
            std::vector<std::string> children;
            const auto found = implementation_->scenes.find(name);
            if (found != implementation_->scenes.end()) {
                obs_scene_enum_items(found->second.get(), &CollectNestedScene, &children);
            }
            return children;
        };
        if (CreatesSceneCycle(sceneName, sourceName, nested)) {
            return Fail(Protocol::ErrorCode::InvalidPayload, "a scene cannot contain itself: " + sourceName);
        }
        obs_scene_add(scene->second.get(), obs_scene_get_source(target->second.get()));
        return {};
    }
    if (obs_source_get_display_name(kind.c_str()) == nullptr) {
        return Fail(Protocol::ErrorCode::ObsFailure, "source kind unavailable: " + kind);
    }
    DataPtr initial;
    if (kind == "browser_source") {
        obs_video_info video{};
        obs_get_video_info(&video);
        initial.reset(obs_data_create());
        obs_data_set_int(initial.get(), "width", video.base_width);
        obs_data_set_int(initial.get(), "height", video.base_height);
    }
    SourcePtr source(obs_source_create_private(kind.c_str(), sourceName.c_str(), initial.get()));
    if (!source) {
        return Fail(Protocol::ErrorCode::ObsFailure, "source kind unavailable: " + kind);
    }
    obs_sceneitem_t* item = obs_scene_add(scene->second.get(), source.get());
    if (item != nullptr && kind == "browser_source") {
        obs_sceneitem_set_scale_filter(item, OBS_SCALE_BICUBIC);
    }
    return {};
}

Status LibObsGateway::RemoveSource(const std::string& sceneName, const std::string& sourceName) {
    std::lock_guard lock(implementation_->mutex);
    const auto scene = implementation_->scenes.find(sceneName);
    if (scene == implementation_->scenes.end()) {
        return Fail(Protocol::ErrorCode::NotFound, "scene not found: " + sceneName);
    }
    obs_sceneitem_t* item = obs_scene_find_source(scene->second.get(), sourceName.c_str());
    if (item == nullptr) {
        return Fail(Protocol::ErrorCode::NotFound, "source not found: " + sourceName);
    }
    obs_sceneitem_remove(item);
    return {};
}

Status LibObsGateway::RenameSource(const std::string& sceneName, const std::string& sourceName,
                                   const std::string& newName) {
    std::lock_guard lock(implementation_->mutex);
    if (newName.empty()) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "source name must not be empty");
    }
    const auto scene = implementation_->scenes.find(sceneName);
    if (scene == implementation_->scenes.end()) {
        return Fail(Protocol::ErrorCode::NotFound, "scene not found: " + sceneName);
    }
    obs_sceneitem_t* item = obs_scene_find_source(scene->second.get(), sourceName.c_str());
    if (item == nullptr) {
        return Fail(Protocol::ErrorCode::NotFound, "source not found: " + sourceName);
    }
    if (sourceName == newName) {
        return {};
    }
    if (obs_scene_find_source(scene->second.get(), newName.c_str()) != nullptr) {
        return Fail(Protocol::ErrorCode::AlreadyExists, "source already exists: " + newName);
    }
    obs_source_set_name(obs_sceneitem_get_source(item), newName.c_str());
    return {};
}


namespace {

constexpr std::array<std::pair<const char*, std::uint32_t>, 9> AlignmentTable = {{
    {"TopLeft", OBS_ALIGN_TOP | OBS_ALIGN_LEFT},
    {"Top", OBS_ALIGN_TOP},
    {"TopRight", OBS_ALIGN_TOP | OBS_ALIGN_RIGHT},
    {"Left", OBS_ALIGN_LEFT},
    {"Center", 0},
    {"Right", OBS_ALIGN_RIGHT},
    {"BottomLeft", OBS_ALIGN_BOTTOM | OBS_ALIGN_LEFT},
    {"Bottom", OBS_ALIGN_BOTTOM},
    {"BottomRight", OBS_ALIGN_BOTTOM | OBS_ALIGN_RIGHT},
}};

constexpr std::array<const char*, 7> BoundsNames = {"None",         "Stretch",       "ScaleInner", "ScaleOuter",
                                                    "ScaleToWidth", "ScaleToHeight", "MaxOnly"};
constexpr std::array<const char*, 7> BlendModeNames = {"Normal",   "Additive", "Subtract", "Screen",
                                                       "Multiply", "Lighten",  "Darken"};
constexpr std::array<const char*, 2> BlendMethodNames = {"Default", "SrgbOff"};

const std::set<std::string> TransformKeys = {
    "positionX",    "positionY",    "rotation",        "scaleX",    "scaleY",     "alignment",
    "boundsType",   "boundsWidth",  "boundsHeight",    "boundsAlignment",         "cropLeft",
    "cropRight",    "cropTop",      "cropBottom",      "blendMode", "blendMethod"};

std::uint32_t AlignmentFlags(const std::string& name) {
    for (const auto& [label, flags] : AlignmentTable) {
        if (name == label) {
            return flags;
        }
    }
    return 0;
}

std::string AlignmentName(std::uint32_t flags) {
    for (const auto& [label, candidate] : AlignmentTable) {
        if (candidate == flags) {
            return label;
        }
    }
    return "Center";
}

template <std::size_t Count>
int IndexOfName(const std::array<const char*, Count>& names, const std::string& name) {
    for (std::size_t index = 0; index < Count; ++index) {
        if (name == names[index]) {
            return static_cast<int>(index);
        }
    }
    return 0;
}

bool CollectItem(obs_scene_t*, obs_sceneitem_t* item, void* context) {
    auto* list = static_cast<std::vector<Protocol::SourceInfo>*>(context);
    obs_source_t* source = obs_sceneitem_get_source(item);
    list->push_back(Protocol::SourceInfo{obs_source_get_name(source), obs_source_get_id(source),
                                         obs_sceneitem_visible(item), obs_sceneitem_locked(item)});
    return true;
}

nlohmann::json ReadTransform(obs_sceneitem_t* item) {
    vec2 position{};
    vec2 scale{};
    vec2 bounds{};
    obs_sceneitem_crop crop{};
    obs_sceneitem_get_pos(item, &position);
    obs_sceneitem_get_scale(item, &scale);
    obs_sceneitem_get_bounds(item, &bounds);
    obs_sceneitem_get_crop(item, &crop);
    const auto boundsType = static_cast<std::size_t>(obs_sceneitem_get_bounds_type(item));
    const auto blendMode = static_cast<std::size_t>(obs_sceneitem_get_blending_mode(item));
    const auto blendMethod = static_cast<std::size_t>(obs_sceneitem_get_blending_method(item));
    return {{"positionX", position.x},
            {"positionY", position.y},
            {"rotation", obs_sceneitem_get_rot(item)},
            {"scaleX", scale.x * 100.0},
            {"scaleY", scale.y * 100.0},
            {"alignment", AlignmentName(obs_sceneitem_get_alignment(item))},
            {"boundsType", BoundsNames[std::min(boundsType, BoundsNames.size() - 1)]},
            {"boundsWidth", bounds.x},
            {"boundsHeight", bounds.y},
            {"boundsAlignment", AlignmentName(obs_sceneitem_get_bounds_alignment(item))},
            {"cropLeft", crop.left},
            {"cropRight", crop.right},
            {"cropTop", crop.top},
            {"cropBottom", crop.bottom},
            {"blendMode", BlendModeNames[std::min(blendMode, BlendModeNames.size() - 1)]},
            {"blendMethod", BlendMethodNames[std::min(blendMethod, BlendMethodNames.size() - 1)]}};
}

void WriteTransform(obs_sceneitem_t* item, const nlohmann::json& values) {
    const nlohmann::json current = ReadTransform(item);
    const auto pick = [&](const char* key) { return values.contains(key) ? values.at(key) : current.at(key); };
    vec2 position{pick("positionX").get<float>(), pick("positionY").get<float>()};
    vec2 scale{pick("scaleX").get<float>() / 100.0F, pick("scaleY").get<float>() / 100.0F};
    vec2 bounds{pick("boundsWidth").get<float>(), pick("boundsHeight").get<float>()};
    obs_sceneitem_crop crop{};
    crop.left = pick("cropLeft").get<int>();
    crop.right = pick("cropRight").get<int>();
    crop.top = pick("cropTop").get<int>();
    crop.bottom = pick("cropBottom").get<int>();
    obs_sceneitem_set_pos(item, &position);
    obs_sceneitem_set_rot(item, pick("rotation").get<float>());
    obs_sceneitem_set_scale(item, &scale);
    obs_sceneitem_set_alignment(item, AlignmentFlags(pick("alignment").get<std::string>()));
    obs_sceneitem_set_bounds_type(
        item, static_cast<obs_bounds_type>(IndexOfName(BoundsNames, pick("boundsType").get<std::string>())));
    obs_sceneitem_set_bounds(item, &bounds);
    obs_sceneitem_set_bounds_alignment(item, AlignmentFlags(pick("boundsAlignment").get<std::string>()));
    obs_sceneitem_set_crop(item, &crop);
    obs_sceneitem_set_blending_mode(
        item, static_cast<obs_blending_type>(IndexOfName(BlendModeNames, pick("blendMode").get<std::string>())));
    obs_sceneitem_set_blending_method(
        item,
        static_cast<obs_blending_method>(IndexOfName(BlendMethodNames, pick("blendMethod").get<std::string>())));
}

}

namespace {

std::string SafeText(const char* text) {
    if (text == nullptr) {
        return {};
    }
    const std::string raw(text);
    if (raw.empty() || MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, raw.c_str(), -1, nullptr, 0) > 0) {
        return raw;
    }
    const int wideLength = MultiByteToWideChar(CP_ACP, 0, raw.c_str(), -1, nullptr, 0);
    if (wideLength <= 1) {
        return {};
    }
    std::wstring wide(static_cast<std::size_t>(wideLength), L'\0');
    MultiByteToWideChar(CP_ACP, 0, raw.c_str(), -1, wide.data(), wideLength);
    return WideToUtf8(wide.c_str());
}

Protocol::PropertyDefinition BaseDefinition(obs_property_t* property) {
    Protocol::PropertyDefinition definition;
    definition.key = obs_property_name(property);
    const char* label = obs_property_description(property);
    definition.label = label != nullptr ? SafeText(label) : definition.key;
    definition.description = SafeText(obs_property_long_description(property));
    definition.group = "Source";
    definition.hidden = !obs_property_visible(property);
    definition.disabled = !obs_property_enabled(property);
    return definition;
}

void AddFontDefinitions(obs_property_t* property, obs_data_t* defaults, std::vector<Protocol::PropertyDefinition>& out) {
    const std::string name = obs_property_name(property);
    obs_data_t* fontDefaults = obs_data_get_default_obj(defaults, name.c_str());
    const char* defaultFace = fontDefaults != nullptr ? obs_data_get_string(fontDefaults, "face") : nullptr;
    const long long defaultSize = fontDefaults != nullptr ? obs_data_get_int(fontDefaults, "size") : 0;
    const long long defaultFlags = fontDefaults != nullptr ? obs_data_get_int(fontDefaults, "flags") : 0;

    Protocol::PropertyDefinition face = BaseDefinition(property);
    face.key = name + ".face";
    face.type = Protocol::PropertyType::Text;
    face.defaultValue = defaultFace != nullptr && *defaultFace != '\0' ? defaultFace : "Arial";
    out.push_back(face);

    Protocol::PropertyDefinition size = BaseDefinition(property);
    size.key = name + ".size";
    size.label = face.label + " Size";
    size.type = Protocol::PropertyType::Int;
    size.min = 1;
    size.max = 2000;
    size.step = 1;
    size.defaultValue = defaultSize > 0 ? defaultSize : 36;
    out.push_back(size);

    const std::array<std::pair<const char*, long long>, 4> styles = {
        {{"bold", 1}, {"italic", 2}, {"underline", 4}, {"strikeout", 8}}};
    for (const auto& [field, flag] : styles) {
        Protocol::PropertyDefinition style = BaseDefinition(property);
        style.key = name + "." + field;
        style.label = std::string(field);
        style.label[0] = static_cast<char>(std::toupper(static_cast<unsigned char>(style.label[0])));
        style.type = Protocol::PropertyType::Bool;
        style.defaultValue = (defaultFlags & flag) != 0;
        out.push_back(style);
    }
    if (fontDefaults != nullptr) {
        obs_data_release(fontDefaults);
    }
}

void AddListDefinition(obs_property_t* property, obs_data_t* defaults, Protocol::PropertyDefinition definition,
                       std::vector<Protocol::PropertyDefinition>& out) {
    const char* name = obs_property_name(property);
    const obs_combo_format format = obs_property_list_format(property);
    definition.type = Protocol::PropertyType::List;
    definition.allowCustomValue = obs_property_list_type(property) == OBS_COMBO_TYPE_EDITABLE;
    const std::size_t count = obs_property_list_item_count(property);
    for (std::size_t index = 0; index < count; ++index) {
        if (obs_property_list_item_disabled(property, index)) {
            continue;
        }
        const char* itemName = obs_property_list_item_name(property, index);
        nlohmann::json value;
        if (format == OBS_COMBO_FORMAT_INT) {
            value = obs_property_list_item_int(property, index);
        } else if (format == OBS_COMBO_FORMAT_FLOAT) {
            value = obs_property_list_item_float(property, index);
        } else if (format == OBS_COMBO_FORMAT_STRING) {
            const char* text = obs_property_list_item_string(property, index);
            value = text != nullptr ? text : "";
        } else {
            return;
        }
        definition.options.push_back(Protocol::PropertyOption{value, SafeText(itemName)});
    }
    if (format == OBS_COMBO_FORMAT_INT) {
        definition.defaultValue = obs_data_get_default_int(defaults, name);
    } else if (format == OBS_COMBO_FORMAT_FLOAT) {
        definition.defaultValue = obs_data_get_default_double(defaults, name);
    } else {
        const char* text = obs_data_get_default_string(defaults, name);
        definition.defaultValue = text != nullptr ? text : "";
    }
    out.push_back(std::move(definition));
}

void TranslateProperties(obs_properties_t* properties, obs_data_t* defaults,
                         std::vector<Protocol::PropertyDefinition>& out) {
    if (properties == nullptr) {
        return;
    }
    for (obs_property_t* property = obs_properties_first(properties); property != nullptr;
         obs_property_next(&property)) {
        Protocol::PropertyDefinition definition = BaseDefinition(property);
        const char* name = obs_property_name(property);
        switch (obs_property_get_type(property)) {
        case OBS_PROPERTY_BOOL:
            definition.type = Protocol::PropertyType::Bool;
            definition.defaultValue = obs_data_get_default_bool(defaults, name);
            out.push_back(std::move(definition));
            break;
        case OBS_PROPERTY_INT: {
            definition.type = Protocol::PropertyType::Int;
            definition.min = obs_property_int_min(property);
            definition.max = obs_property_int_max(property);
            definition.step = obs_property_int_step(property);
            const char* suffix = obs_property_int_suffix(property);
            definition.suffix = suffix != nullptr ? suffix : "";
            definition.defaultValue = obs_data_get_default_int(defaults, name);
            out.push_back(std::move(definition));
            break;
        }
        case OBS_PROPERTY_FLOAT: {
            definition.type = Protocol::PropertyType::Float;
            definition.min = obs_property_float_min(property);
            definition.max = obs_property_float_max(property);
            definition.step = obs_property_float_step(property);
            const char* suffix = obs_property_float_suffix(property);
            definition.suffix = suffix != nullptr ? suffix : "";
            definition.defaultValue = obs_data_get_default_double(defaults, name);
            out.push_back(std::move(definition));
            break;
        }
        case OBS_PROPERTY_TEXT: {
            const obs_text_type textType = obs_property_text_type(property);
            if (textType == OBS_TEXT_INFO) {
                break;
            }
            definition.type = textType == OBS_TEXT_MULTILINE ? Protocol::PropertyType::Multiline
                                                              : Protocol::PropertyType::Text;
            const char* text = obs_data_get_default_string(defaults, name);
            definition.defaultValue = text != nullptr ? text : "";
            out.push_back(std::move(definition));
            break;
        }
        case OBS_PROPERTY_PATH: {
            definition.type = Protocol::PropertyType::Path;
            const char* text = obs_data_get_default_string(defaults, name);
            definition.defaultValue = text != nullptr ? text : "";
            out.push_back(std::move(definition));
            break;
        }
        case OBS_PROPERTY_LIST:
            AddListDefinition(property, defaults, std::move(definition), out);
            break;
        case OBS_PROPERTY_COLOR:
        case OBS_PROPERTY_COLOR_ALPHA:
            definition.type = Protocol::PropertyType::Color;
            definition.defaultValue = NativeValueCodec::ColorToHex(obs_data_get_default_int(defaults, name));
            out.push_back(std::move(definition));
            break;
        case OBS_PROPERTY_FONT:
            AddFontDefinitions(property, defaults, out);
            break;
        case OBS_PROPERTY_GROUP:
            TranslateProperties(obs_property_group_content(property), defaults, out);
            break;
        default:
            break;
        }
    }
}

}

Result<std::vector<Protocol::SourceInfo>> LibObsGateway::ListSources(const std::string& sceneName) const {
    std::lock_guard lock(implementation_->mutex);
    const auto scene = implementation_->scenes.find(sceneName);
    if (scene == implementation_->scenes.end()) {
        return Fail(Protocol::ErrorCode::NotFound, "scene not found: " + sceneName);
    }
    std::vector<Protocol::SourceInfo> sources;
    obs_scene_enum_items(scene->second.get(), &CollectItem, &sources);
    std::reverse(sources.begin(), sources.end());
    return sources;
}

Result<IObsGateway::NativeDefinitions> LibObsGateway::DescribeKindProperties(const std::string& kind) const {
    std::lock_guard lock(implementation_->mutex);
    DataPtr defaults(obs_get_source_defaults(kind.c_str()));
    PropertiesPtr properties(obs_get_source_properties(kind.c_str()));
    std::vector<Protocol::PropertyDefinition> definitions;
    TranslateProperties(properties.get(), defaults.get(), definitions);
    return NativeDefinitions{std::move(definitions)};
}

Result<IObsGateway::NativeDefinitions> LibObsGateway::DescribeSourceProperties(
    const std::string& sceneName, const std::string& sourceName) const {
    std::lock_guard lock(implementation_->mutex);
    const auto scene = implementation_->scenes.find(sceneName);
    if (scene == implementation_->scenes.end()) {
        return Fail(Protocol::ErrorCode::NotFound, "scene not found: " + sceneName);
    }
    obs_sceneitem_t* item = obs_scene_find_source(scene->second.get(), sourceName.c_str());
    if (item == nullptr) {
        return Fail(Protocol::ErrorCode::NotFound, "source not found: " + sourceName);
    }
    obs_source_t* source = obs_sceneitem_get_source(item);
    PropertiesPtr properties(obs_source_properties(source));
    DataPtr settings(obs_source_get_settings(source));
    DataPtr defaults(obs_get_source_defaults(obs_source_get_id(source)));
    if (properties) {
        obs_properties_apply_settings(properties.get(), settings.get());
    }
    std::vector<Protocol::PropertyDefinition> definitions;
    TranslateProperties(properties.get(), defaults.get(), definitions);
    return NativeDefinitions{std::move(definitions)};
}

Result<nlohmann::json> LibObsGateway::GetSourceSettings(const std::string& sceneName,
                                                        const std::string& sourceName) const {
    std::lock_guard lock(implementation_->mutex);
    const auto scene = implementation_->scenes.find(sceneName);
    if (scene == implementation_->scenes.end()) {
        return Fail(Protocol::ErrorCode::NotFound, "scene not found: " + sceneName);
    }
    obs_sceneitem_t* item = obs_scene_find_source(scene->second.get(), sourceName.c_str());
    if (item == nullptr) {
        return Fail(Protocol::ErrorCode::NotFound, "source not found: " + sourceName);
    }
    if (obs_scene_from_source(obs_sceneitem_get_source(item)) != nullptr) {
        return nlohmann::json(ReadTransform(item));
    }
    DataPtr settings(obs_source_get_settings(obs_sceneitem_get_source(item)));
    nlohmann::json values = nlohmann::json::parse(obs_data_get_json_with_defaults(settings.get()), nullptr, false);
    if (!values.is_object()) {
        values = nlohmann::json::object();
    }
    values.update(ReadTransform(item));
    return values;
}

Status LibObsGateway::UpdateSourceSettings(const std::string& sceneName, const std::string& sourceName,
                                           const nlohmann::json& settings) {
    std::lock_guard lock(implementation_->mutex);
    const auto scene = implementation_->scenes.find(sceneName);
    if (scene == implementation_->scenes.end()) {
        return Fail(Protocol::ErrorCode::NotFound, "scene not found: " + sceneName);
    }
    obs_sceneitem_t* item = obs_scene_find_source(scene->second.get(), sourceName.c_str());
    if (item == nullptr) {
        return Fail(Protocol::ErrorCode::NotFound, "source not found: " + sourceName);
    }
    nlohmann::json transform = nlohmann::json::object();
    nlohmann::json sourceValues = nlohmann::json::object();
    for (const auto& [key, value] : settings.items()) {
        (TransformKeys.contains(key) ? transform : sourceValues)[key] = value;
    }
    if (!transform.empty()) {
        WriteTransform(item, transform);
    }
    if (!sourceValues.empty() && obs_scene_from_source(obs_sceneitem_get_source(item)) == nullptr) {
        DataPtr data(obs_data_create_from_json(sourceValues.dump().c_str()));
        obs_source_update(obs_sceneitem_get_source(item), data.get());
    }
    return {};
}

Result<Protocol::SourceGetLayoutResponse> LibObsGateway::GetSceneLayout(const std::string& sceneName) const {
    std::lock_guard lock(implementation_->mutex);
    const auto scene = implementation_->scenes.find(sceneName);
    if (scene == implementation_->scenes.end()) {
        return Fail(Protocol::ErrorCode::NotFound, "scene not found: " + sceneName);
    }
    obs_video_info video{};
    obs_get_video_info(&video);
    Protocol::SourceGetLayoutResponse layout{video.base_width, video.base_height, {}};
    obs_scene_enum_items(
        scene->second.get(),
        [](obs_scene_t*, obs_sceneitem_t* item, void* context) {
            auto* items = static_cast<std::vector<Protocol::SourceLayoutItem>*>(context);
            matrix4 matrix{};
            obs_sceneitem_get_box_transform(item, &matrix);
            const std::array<std::array<float, 2>, 4> corners = {{{0.0F, 0.0F}, {1.0F, 0.0F}, {0.0F, 1.0F}, {1.0F, 1.0F}}};
            double left = 1e18;
            double top = 1e18;
            double right = -1e18;
            double bottom = -1e18;
            for (const auto& corner : corners) {
                vec3 input{};
                vec3_set(&input, corner[0], corner[1], 0.0F);
                vec3 mapped{};
                vec3_transform(&mapped, &input, &matrix);
                left = std::min<double>(left, mapped.x);
                right = std::max<double>(right, mapped.x);
                top = std::min<double>(top, mapped.y);
                bottom = std::max<double>(bottom, mapped.y);
            }
            obs_source_t* source = obs_sceneitem_get_source(item);
            const obs_bounds_type boundsType = obs_sceneitem_get_bounds_type(item);
            if (boundsType != OBS_BOUNDS_NONE && boundsType != OBS_BOUNDS_SCALE_OUTER &&
                obs_sceneitem_get_rot(item) == 0.0F) {
                obs_sceneitem_crop crop{};
                obs_sceneitem_get_crop(item, &crop);
                const double sourceWidth = static_cast<double>(obs_source_get_width(source)) - crop.left - crop.right;
                const double sourceHeight = static_cast<double>(obs_source_get_height(source)) - crop.top - crop.bottom;
                const double boundsWidth = right - left;
                const double boundsHeight = bottom - top;
                if (sourceWidth > 0.0 && sourceHeight > 0.0) {
                    const double horizontal = boundsWidth / sourceWidth;
                    const double vertical = boundsHeight / sourceHeight;
                    double scaleX = horizontal;
                    double scaleY = vertical;
                    if (boundsType == OBS_BOUNDS_SCALE_INNER) {
                        scaleX = scaleY = std::min(horizontal, vertical);
                    } else if (boundsType == OBS_BOUNDS_SCALE_TO_WIDTH) {
                        scaleX = scaleY = horizontal;
                    } else if (boundsType == OBS_BOUNDS_SCALE_TO_HEIGHT) {
                        scaleX = scaleY = vertical;
                    } else if (boundsType == OBS_BOUNDS_MAX_ONLY) {
                        scaleX = scaleY = std::min(1.0, std::min(horizontal, vertical));
                    }
                    const double contentWidth = sourceWidth * scaleX;
                    const double contentHeight = sourceHeight * scaleY;
                    const std::uint32_t alignment = obs_sceneitem_get_bounds_alignment(item);
                    double offsetX = (boundsWidth - contentWidth) / 2.0;
                    if ((alignment & OBS_ALIGN_LEFT) != 0U) {
                        offsetX = 0.0;
                    } else if ((alignment & OBS_ALIGN_RIGHT) != 0U) {
                        offsetX = boundsWidth - contentWidth;
                    }
                    double offsetY = (boundsHeight - contentHeight) / 2.0;
                    if ((alignment & OBS_ALIGN_TOP) != 0U) {
                        offsetY = 0.0;
                    } else if ((alignment & OBS_ALIGN_BOTTOM) != 0U) {
                        offsetY = boundsHeight - contentHeight;
                    }
                    left += offsetX;
                    top += offsetY;
                    right = left + contentWidth;
                    bottom = top + contentHeight;
                }
            }
            items->push_back(Protocol::SourceLayoutItem{obs_source_get_name(source), left, top, right - left,
                                                        bottom - top, obs_sceneitem_get_rot(item),
                                                        obs_sceneitem_visible(item), obs_sceneitem_locked(item)});
            return true;
        },
        &layout.items);
    return layout;
}

Status LibObsGateway::SetSourceGeometry(const std::string& sceneName, const std::string& sourceName, double x,
                                        double y, double width, double height) {
    std::lock_guard lock(implementation_->mutex);
    const auto scene = implementation_->scenes.find(sceneName);
    if (scene == implementation_->scenes.end()) {
        return Fail(Protocol::ErrorCode::NotFound, "scene not found: " + sceneName);
    }
    obs_sceneitem_t* item = obs_scene_find_source(scene->second.get(), sourceName.c_str());
    if (item == nullptr) {
        return Fail(Protocol::ErrorCode::NotFound, "source not found: " + sourceName);
    }
    const std::uint32_t alignment = obs_sceneitem_get_alignment(item);
    double anchorX = x + width / 2.0;
    if ((alignment & OBS_ALIGN_LEFT) != 0U) {
        anchorX = x;
    } else if ((alignment & OBS_ALIGN_RIGHT) != 0U) {
        anchorX = x + width;
    }
    double anchorY = y + height / 2.0;
    if ((alignment & OBS_ALIGN_TOP) != 0U) {
        anchorY = y;
    } else if ((alignment & OBS_ALIGN_BOTTOM) != 0U) {
        anchorY = y + height;
    }
    vec2 position{static_cast<float>(anchorX), static_cast<float>(anchorY)};
    {
        matrix4 box{};
        obs_sceneitem_get_box_transform(item, &box);
        const double currentWidth = std::hypot(box.x.x, box.x.y);
        const double currentHeight = std::hypot(box.y.x, box.y.y);
        obs_sceneitem_set_bounds_type(item, OBS_BOUNDS_NONE);
        obs_sceneitem_crop crop{};
        obs_sceneitem_get_crop(item, &crop);
        obs_source_t* source = obs_sceneitem_get_source(item);
        const bool resized = std::abs(width - currentWidth) > 0.5 || std::abs(height - currentHeight) > 0.5;
        if (resized && std::string_view(obs_source_get_id(source)) == "browser_source") {
            const auto pixels = [](double value, int cropped) {
                return std::clamp(static_cast<int>(std::lround(value)) + cropped, 1, 16384);
            };
            DataPtr browserSettings(obs_source_get_settings(source));
            obs_data_set_int(browserSettings.get(), "width", pixels(width, crop.left + crop.right));
            obs_data_set_int(browserSettings.get(), "height", pixels(height, crop.top + crop.bottom));
            obs_source_update(source, browserSettings.get());
            vec2 unit{1.0F, 1.0F};
            obs_sceneitem_set_scale(item, &unit);
            obs_sceneitem_set_pos(item, &position);
            return {};
        }
        const double baseWidth =
            std::max<double>(1.0, static_cast<double>(obs_source_get_width(source)) - crop.left - crop.right);
        const double baseHeight =
            std::max<double>(1.0, static_cast<double>(obs_source_get_height(source)) - crop.top - crop.bottom);
        vec2 scale{static_cast<float>(width / baseWidth), static_cast<float>(height / baseHeight)};
        obs_sceneitem_set_scale(item, &scale);
    }
    obs_sceneitem_set_pos(item, &position);
    return {};
}

Status LibObsGateway::SetSourceFlags(const std::string& sceneName, const std::string& sourceName, bool visible,
                                     bool locked) {
    std::lock_guard lock(implementation_->mutex);
    const auto scene = implementation_->scenes.find(sceneName);
    if (scene == implementation_->scenes.end()) {
        return Fail(Protocol::ErrorCode::NotFound, "scene not found: " + sceneName);
    }
    obs_sceneitem_t* item = obs_scene_find_source(scene->second.get(), sourceName.c_str());
    if (item == nullptr) {
        return Fail(Protocol::ErrorCode::NotFound, "source not found: " + sourceName);
    }
    obs_sceneitem_set_visible(item, visible);
    obs_sceneitem_set_locked(item, locked);
    return {};
}

Status LibObsGateway::StartStream(const StreamTarget& target) {
    std::unique_lock lock(implementation_->mutex);
    implementation_->Reset(implementation_->stream);
    implementation_->stopRequested = false;

    std::vector<StreamDestinationTarget> destinations = target.destinations;
    if (destinations.empty()) {
        destinations.push_back(StreamDestinationTarget{"default", target.protocol, target.url, target.key});
    }
    const OutputConfiguration configuration = implementation_->outputConfiguration;
    const std::size_t attempts = EncoderCandidates(configuration).size();
    Status last = Fail(Protocol::ErrorCode::ObsFailure, "stream output could not be started");
    std::vector<StreamDestinationEvent> failures;
    for (std::size_t attempt = 0; attempt < attempts; ++attempt) {
        implementation_->Reset(implementation_->stream);
        failures.clear();
        OutputPipeline& pipeline = implementation_->stream;
        obs_video_info info{};
        obs_get_video_info(&info);
        std::string usedEncoder;
        pipeline.videoEncoder = CreateOutputEncoder(configuration, implementation_->videoConfiguration, info,
                                                    target.bitrateKbps, 0, attempt, usedEncoder);
        DataPtr audioSettings = implementation_->MakeData();
        obs_data_set_int(audioSettings.get(), "bitrate", configuration.audioBitrateKbps);
        pipeline.audioEncoder.reset(
            obs_audio_encoder_create("ffmpeg_aac", "AudioEncoder", audioSettings.get(), 0, nullptr));
        if (!pipeline.videoEncoder || !pipeline.audioEncoder) {
            last = Fail(Protocol::ErrorCode::ObsFailure, "encoders unavailable");
            continue;
        }
        obs_encoder_set_audio(pipeline.audioEncoder.get(), obs_get_audio());
        std::printf("[output] streaming to %zu destination(s) with the %s encoder at %dx%d\n", destinations.size(),
                    usedEncoder.c_str(), implementation_->videoConfiguration.outputWidth,
                    implementation_->videoConfiguration.outputHeight);
        std::fflush(stdout);

        bool firstFailed = false;
        std::size_t started = 0;
        for (std::size_t index = 0; index < destinations.size(); ++index) {
            const StreamDestinationTarget& destination = destinations[index];
            DestinationOutput entry;
            entry.context = std::make_unique<DestinationContext>();
            entry.context->implementation = implementation_.get();
            entry.context->id = destination.id;
            DataPtr outputSettings = implementation_->MakeData();
            const char* outputId = "rtmp_output";
            if (destination.protocol == Protocol::StreamProtocol::Rtmp) {
                DataPtr serviceSettings = implementation_->MakeData();
                obs_data_set_string(serviceSettings.get(), "server", destination.url.c_str());
                obs_data_set_string(serviceSettings.get(), "key", destination.key.c_str());
                entry.service.reset(
                    obs_service_create("rtmp_custom", "StreamService", serviceSettings.get(), nullptr));
                if (!entry.service) {
                    failures.push_back(StreamDestinationEvent{destination.id, StreamEventKind::Stopped, false, true,
                                                              "rtmp service unavailable"});
                    firstFailed = firstFailed || index == 0;
                    continue;
                }
            } else {
                outputId = "ffmpeg_mpegts_muxer";
                std::string address = destination.url;
                if (!destination.key.empty()) {
                    address += (address.find('?') == std::string::npos ? "?" : "&");
                    address += "streamid=" + destination.key;
                }
                obs_data_set_string(outputSettings.get(), "path", address.c_str());
                obs_data_set_string(outputSettings.get(), "url", address.c_str());
            }
            entry.output.reset(obs_output_create(outputId, ("StreamOutput " + destination.id).c_str(),
                                                 outputSettings.get(), nullptr));
            if (!entry.output) {
                failures.push_back(StreamDestinationEvent{destination.id, StreamEventKind::Stopped, false, true,
                                                          "output unavailable"});
                firstFailed = firstFailed || index == 0;
                continue;
            }
            obs_output_set_video_encoder(entry.output.get(), pipeline.videoEncoder.get());
            obs_output_set_audio_encoder(entry.output.get(), pipeline.audioEncoder.get(), 0);
            if (entry.service) {
                obs_output_set_service(entry.output.get(), entry.service.get());
            }
            obs_output_set_reconnect_settings(entry.output.get(),
                                              configuration.reconnectEnabled ? configuration.reconnectMaxAttempts : 0,
                                              configuration.reconnectDelaySeconds);
            signal_handler_t* signals = obs_output_get_signal_handler(entry.output.get());
            signal_handler_connect(signals, "start", HandleOutputStart, entry.context.get());
            signal_handler_connect(signals, "stop", HandleOutputStop, entry.context.get());
            signal_handler_connect(signals, "reconnect", HandleOutputReconnect, entry.context.get());
            signal_handler_connect(signals, "reconnect_success", HandleOutputReconnectSuccess, entry.context.get());
            if (obs_output_start(entry.output.get())) {
                ++started;
                pipeline.destinations.push_back(std::move(entry));
                continue;
            }
            const char* error = obs_output_get_last_error(entry.output.get());
            const std::string message = error != nullptr ? error : "output start failed";
            failures.push_back(StreamDestinationEvent{destination.id, StreamEventKind::Stopped, false, true, message});
            if (index == 0) {
                firstFailed = true;
                last = Fail(Protocol::ErrorCode::ObsFailure, message);
                break;
            }
        }
        if (firstFailed && started == 0) {
            continue;
        }
        if (started == 0) {
            last = Fail(Protocol::ErrorCode::ObsFailure, failures.empty() ? "no destination could be started" : failures.front().reason);
            break;
        }
        StreamEventHandler handler;
        {
            std::lock_guard eventLock(implementation_->eventMutex);
            handler = implementation_->eventHandler;
        }
        lock.unlock();
        if (handler) {
            for (const auto& failure : failures) {
                handler(failure);
            }
        }
        return {};
    }
    implementation_->Reset(implementation_->stream);
    return last;
}

namespace {

constexpr std::chrono::seconds OutputStopTimeout{5};

void WaitForOutputsToStop(const std::vector<obs_output_t*>& outputs) {
    struct Waiter {
        obs_output_t* output;
        signal_handler_t* signals;
        std::promise<void> stopped;
    };
    auto onStop = [](void* data, calldata_t*) {
        static_cast<Waiter*>(data)->stopped.set_value();
    };
    std::vector<std::unique_ptr<Waiter>> waiters;
    waiters.reserve(outputs.size());
    for (obs_output_t* output : outputs) {
        if (output == nullptr) {
            continue;
        }
        auto waiter = std::make_unique<Waiter>();
        waiter->output = output;
        waiter->signals = obs_output_get_signal_handler(output);
        signal_handler_connect(waiter->signals, "stop", onStop, waiter.get());
        obs_output_stop(output);
        waiters.push_back(std::move(waiter));
    }
    for (auto& waiter : waiters) {
        const auto status = waiter->stopped.get_future().wait_for(OutputStopTimeout);
        signal_handler_disconnect(waiter->signals, "stop", onStop, waiter.get());
        if (status != std::future_status::ready) {
            obs_output_force_stop(waiter->output);
        }
    }
}

}

Status LibObsGateway::StopStream() {
    std::lock_guard lock(implementation_->mutex);
    OutputPipeline& pipeline = implementation_->stream;
    if (pipeline.destinations.empty()) {
        return {};
    }
    implementation_->stopRequested = true;
    std::vector<obs_output_t*> outputs;
    outputs.reserve(pipeline.destinations.size());
    for (auto& destination : pipeline.destinations) {
        outputs.push_back(destination.output.get());
    }
    WaitForOutputsToStop(outputs);
    return {};
}

void LibObsGateway::SetStreamEventHandler(StreamEventHandler handler) {
    std::lock_guard lock(implementation_->eventMutex);
    implementation_->eventHandler = std::move(handler);
}

Status LibObsGateway::StartRecording(const std::filesystem::path& path) {
    std::lock_guard lock(implementation_->mutex);
    implementation_->Reset(implementation_->recording);
    const std::size_t attempts = EncoderCandidates(implementation_->outputConfiguration).size();
    Status last = Fail(Protocol::ErrorCode::ObsFailure, "recording output failed to start");
    for (std::size_t attempt = 0; attempt < attempts; ++attempt) {
        implementation_->Reset(implementation_->recording);
        DataPtr outputSettings = implementation_->MakeData();
        obs_data_set_string(outputSettings.get(), "path", PathToUtf8(path).c_str());
        const std::string extension = path.extension().string();
        if (extension == ".mp4" || extension == ".mov") {
            obs_data_set_string(outputSettings.get(), "muxer_settings",
                                "movflags=frag_keyframe+empty_moov+delay_moov");
        }
        if (auto status = implementation_->BuildPipeline(
                implementation_->recording, "ffmpeg_muxer", "RecordingOutput",
                implementation_->outputConfiguration.recordingBitrateKbps, outputSettings.get(), nullptr, attempt,
                implementation_->outputConfiguration.recordingQp);
            !status) {
            last = status;
            continue;
        }
        if (obs_output_start(implementation_->recording.output.get())) {
            return {};
        }
        const char* error = obs_output_get_last_error(implementation_->recording.output.get());
        last = Fail(Protocol::ErrorCode::ObsFailure, error != nullptr ? error : "recording output failed to start");
    }
    implementation_->Reset(implementation_->recording);
    return last;
}

Status LibObsGateway::StopRecording() {
    std::lock_guard lock(implementation_->mutex);
    if (implementation_->recording.output) {
        WaitForOutputsToStop({implementation_->recording.output.get()});
        implementation_->Reset(implementation_->recording);
    }
    return {};
}

std::vector<Protocol::AudioChannelInfo> LibObsGateway::ListAudioChannels() const {
    std::lock_guard lock(implementation_->mutex);
    std::vector<Protocol::AudioChannelInfo> result;
    for (const auto& [name, source] : implementation_->audioSources) {
        const auto deviceId = implementation_->audioDeviceIds.find(name);
        result.push_back(Protocol::AudioChannelInfo{
            name, obs_source_get_volume(source.get()), obs_source_muted(source.get()),
            deviceId == implementation_->audioDeviceIds.end() ? "default" : deviceId->second,
            name == "Microphone" ? Protocol::AudioDeviceKind::Input : Protocol::AudioDeviceKind::Output,
            obs_source_get_monitoring_enabled(source.get()),
            static_cast<int>(obs_source_get_sync_offset(source.get()) / 1000000)});
    }
    implementation_->SyncSceneAudio();
    for (obs_source_t* source : implementation_->SceneAudioSources()) {
        result.push_back(Protocol::AudioChannelInfo{obs_source_get_name(source), obs_source_get_volume(source),
                                                    obs_source_muted(source), "", Protocol::AudioDeviceKind::Output,
                                                    obs_source_get_monitoring_enabled(source),
                                                    static_cast<int>(obs_source_get_sync_offset(source) / 1000000)});
    }
    return result;
}

std::vector<Protocol::AudioLevel> LibObsGateway::ReadAudioLevels() const {
    std::lock_guard lock(implementation_->mutex);
    std::vector<Protocol::AudioLevel> result;
    for (const auto& [name, meter] : implementation_->levelMeters) {
        const auto source = implementation_->audioSources.find(name);
        const bool muted = source != implementation_->audioSources.end() && obs_source_muted(source->second.get());
        result.push_back(Protocol::AudioLevel{name, muted ? -100.0 : meter->PeakDb(), muted ? -100.0 : meter->RmsDb()});
    }
    implementation_->SyncSceneAudio();
    for (const auto& [name, entry] : implementation_->sceneMeters) {
        const bool muted = obs_source_muted(entry.source);
        result.push_back(Protocol::AudioLevel{name, muted ? -100.0 : entry.meter->PeakDb(),
                                              muted ? -100.0 : entry.meter->RmsDb()});
    }
    return result;
}

Status LibObsGateway::SetAudioVolume(const std::string& name, double volume) {
    std::lock_guard lock(implementation_->mutex);
    obs_source_t* source = implementation_->FindAudioSource(name);
    if (source == nullptr) {
        return Fail(Protocol::ErrorCode::NotFound, "audio channel not found: " + name);
    }
    obs_source_set_volume(source, static_cast<float>(volume));
    return {};
}

Status LibObsGateway::SetAudioDevice(const std::string& name, const std::string& deviceId) {
    std::lock_guard lock(implementation_->mutex);
    const auto found = implementation_->audioSources.find(name);
    if (found == implementation_->audioSources.end()) {
        return Fail(Protocol::ErrorCode::NotFound, "audio channel not found: " + name);
    }
    DataPtr settings(obs_source_get_settings(found->second.get()));
    obs_data_set_string(settings.get(), "device_id", deviceId.c_str());
    obs_source_update(found->second.get(), settings.get());
    implementation_->audioDeviceIds[name] = deviceId;
    return {};
}

Result<std::vector<Protocol::AudioFilterInfo>> LibObsGateway::ListAudioFilters(const std::string& name) const {
    std::lock_guard lock(implementation_->mutex);
    if (implementation_->FindAudioSource(name) == nullptr) {
        return Fail(Protocol::ErrorCode::NotFound, "audio channel not found: " + name);
    }
    std::vector<Protocol::AudioFilterInfo> result;
    const auto found = implementation_->filterStates.find(name);
    if (found != implementation_->filterStates.end()) {
        for (const auto& [kind, info] : found->second) {
            result.push_back(info);
        }
    }
    return result;
}

Status LibObsGateway::SetAudioFilter(const std::string& name, const std::string& kind, bool enabled,
                                     const nlohmann::json& values) {
    std::lock_guard lock(implementation_->mutex);
    obs_source_t* source = implementation_->FindAudioSource(name);
    if (source == nullptr) {
        return Fail(Protocol::ErrorCode::NotFound, "audio channel not found: " + name);
    }
    if (AudioFilterCatalog::Find(kind) == nullptr) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "unknown filter: " + kind);
    }
    auto& states = implementation_->filterStates[name];
    states[kind] = Protocol::AudioFilterInfo{kind, enabled, values};
    auto& chain = implementation_->filterSources[name];
    const auto existing = chain.find(kind);
    if (enabled && existing != chain.end()) {
        DataPtr settings(obs_data_create_from_json(values.dump().c_str()));
        obs_source_update(existing->second.get(), settings.get());
        return {};
    }
    if (!enabled && existing == chain.end()) {
        return {};
    }
    for (auto& [filterKind, filter] : chain) {
        obs_source_filter_remove(source, filter.get());
    }
    if (!enabled) {
        chain.erase(kind);
    }
    for (const auto& entry : AudioFilterCatalog::All()) {
        const auto state = states.find(entry.kind);
        if (state == states.end() || !state->second.enabled) {
            continue;
        }
        auto current = chain.find(entry.kind);
        if (current == chain.end()) {
            DataPtr settings(obs_data_create_from_json(state->second.values.dump().c_str()));
            SourcePtr created(obs_source_create_private(entry.obsId.c_str(), entry.kind.c_str(), settings.get()));
            if (!created) {
                return Fail(Protocol::ErrorCode::ObsFailure, "the " + entry.kind + " filter is not available");
            }
            current = chain.emplace(entry.kind, std::move(created)).first;
        }
        obs_source_filter_add(source, current->second.get());
    }
    return {};
}

Status LibObsGateway::SetAudioSyncOffset(const std::string& name, int offsetMs) {
    std::lock_guard lock(implementation_->mutex);
    obs_source_t* source = implementation_->FindAudioSource(name);
    if (source == nullptr) {
        return Fail(Protocol::ErrorCode::NotFound, "audio channel not found: " + name);
    }
    obs_source_set_sync_offset(source, static_cast<std::int64_t>(offsetMs) * 1000000);
    return {};
}

Status LibObsGateway::SetAudioMonitoring(const std::string& name, bool enabled) {
    std::lock_guard lock(implementation_->mutex);
    obs_source_t* source = implementation_->FindAudioSource(name);
    if (source == nullptr) {
        return Fail(Protocol::ErrorCode::NotFound, "audio channel not found: " + name);
    }
    obs_source_set_monitoring_enabled(source, enabled);
    return {};
}

Status LibObsGateway::ReorderSources(const std::string& sceneName, const std::vector<std::string>& topFirst) {
    std::lock_guard lock(implementation_->mutex);
    const auto scene = implementation_->scenes.find(sceneName);
    if (scene == implementation_->scenes.end()) {
        return Fail(Protocol::ErrorCode::NotFound, "scene not found: " + sceneName);
    }
    std::vector<Protocol::SourceInfo> current;
    obs_scene_enum_items(scene->second.get(), &CollectItem, &current);
    if (current.size() != topFirst.size()) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "the order must list every source of the scene");
    }
    std::set<std::string> seen;
    std::vector<obs_sceneitem_t*> items;
    for (const auto& name : topFirst) {
        obs_sceneitem_t* item = obs_scene_find_source(scene->second.get(), name.c_str());
        if (item == nullptr) {
            return Fail(Protocol::ErrorCode::NotFound, "source not found: " + name);
        }
        if (!seen.insert(name).second) {
            return Fail(Protocol::ErrorCode::InvalidPayload, "duplicate source in the order: " + name);
        }
        items.push_back(item);
    }
    for (std::size_t index = 0; index < items.size(); ++index) {
        obs_sceneitem_set_order_position(items[items.size() - 1 - index], static_cast<int>(index));
    }
    return {};
}

Status LibObsGateway::SetAudioMuted(const std::string& name, bool muted) {
    std::lock_guard lock(implementation_->mutex);
    obs_source_t* source = implementation_->FindAudioSource(name);
    if (source == nullptr) {
        return Fail(Protocol::ErrorCode::NotFound, "audio channel not found: " + name);
    }
    obs_source_set_muted(source, muted);
    return {};
}

OutputCounters LibObsGateway::ReadCounters() const {
    std::lock_guard lock(implementation_->mutex);
    OutputCounters counters;
    counters.framesPerSecond = obs_get_active_fps();
    counters.totalFrames = obs_get_total_frames();
    counters.laggedFrames = obs_get_lagged_frames();
    for (const auto& destination : implementation_->stream.destinations) {
        counters.streamedBytes += obs_output_get_total_bytes(destination.output.get());
        counters.networkDroppedFrames +=
            static_cast<std::uint64_t>(obs_output_get_frames_dropped(destination.output.get()));
        counters.congestion = std::max(
            counters.congestion, static_cast<double>(obs_output_get_congestion(destination.output.get())));
    }
    counters.droppedFrames = counters.laggedFrames + counters.networkDroppedFrames;
    return counters;
}

Status LibObsGateway::ConfigureOutput(const OutputConfiguration& configuration) {
    std::lock_guard lock(implementation_->mutex);
    implementation_->outputConfiguration = configuration;
    return {};
}

Result<Protocol::VideoConfigureResponse> LibObsGateway::ConfigureVideo(const VideoConfiguration& configuration) {
    {
        std::lock_guard lock(implementation_->mutex);
        if ((implementation_->stream.output && obs_output_active(implementation_->stream.output.get())) ||
            (implementation_->recording.output && obs_output_active(implementation_->recording.output.get()))) {
            return Fail(Protocol::ErrorCode::InvalidState,
                        "stop streaming and recording before changing the video settings");
        }
    }
    obs_video_info current{};
    obs_get_video_info(&current);
    const bool unchanged = current.base_width == static_cast<std::uint32_t>(configuration.baseWidth) &&
                           current.base_height == static_cast<std::uint32_t>(configuration.baseHeight) &&
                           current.fps_num == static_cast<std::uint32_t>(configuration.fps) &&
                           current.scale_type == ToObsScale(configuration.downscaleFilter);
    if (unchanged) {
        {
            std::lock_guard lock(implementation_->mutex);
            implementation_->videoConfiguration = configuration;
        }
        return Protocol::VideoConfigureResponse{current.base_width, current.base_height, false};
    }

    PreviewFrameHandler handler;
    int previewWidth = 0;
    int previewFps = 0;
    {
        std::lock_guard lock(implementation_->previewMutex);
        if (implementation_->previewRunning) {
            handler = implementation_->previewHandler;
            previewWidth = implementation_->previewRequestedWidth;
            previewFps = implementation_->previewRequestedFps;
        }
    }
    if (handler) {
        StopPreviewCapture();
    }
    const bool sharedWasActive = implementation_->sharedPreview.IsActive();
    implementation_->sharedPreview.Stop();

    obs_video_info info = current;
    info.fps_num = static_cast<std::uint32_t>(configuration.fps);
    info.fps_den = 1;
    info.base_width = static_cast<std::uint32_t>(configuration.baseWidth);
    info.base_height = static_cast<std::uint32_t>(configuration.baseHeight);
    info.output_width = info.base_width;
    info.output_height = info.base_height;
    info.scale_type = ToObsScale(configuration.downscaleFilter);
    Status result;
    if (obs_reset_video(&info) != OBS_VIDEO_SUCCESS) {
        result = Fail(Protocol::ErrorCode::ObsFailure, "the video settings could not be applied");
    } else {
        std::lock_guard lock(implementation_->mutex);
        implementation_->videoConfiguration = configuration;
        implementation_->ApplyTransitionSize();
    }
    if (handler) {
        static_cast<void>(StartPreviewCapture(previewWidth, previewFps, std::move(handler)));
    }
    if (!result) {
        return std::unexpected(result.error());
    }
    obs_video_info applied{};
    obs_get_video_info(&applied);
    return Protocol::VideoConfigureResponse{applied.base_width, applied.base_height, sharedWasActive};
}

Result<PreviewSize> LibObsGateway::StartPreviewCapture(int width, int framesPerSecond, PreviewFrameHandler handler) {
    obs_video_info info{};
    if (!obs_get_video_info(&info) || info.base_width == 0 || info.base_height == 0) {
        return Fail(Protocol::ErrorCode::InvalidState, "video is not initialized");
    }
    const int height = std::max(
        2, static_cast<int>(static_cast<std::uint64_t>(width) * info.base_height / info.base_width) & ~1);
    width &= ~1;
    {
        std::lock_guard lock(implementation_->previewMutex);
        if (implementation_->previewRunning) {
            return Fail(Protocol::ErrorCode::InvalidState, "preview is already running");
        }
        implementation_->previewHandler = std::move(handler);
        implementation_->previewRequestedWidth = width;
        implementation_->previewRequestedFps = framesPerSecond;
    }
    if (StartEncodedPreview(*implementation_, width, height, framesPerSecond, info)) {
        std::lock_guard lock(implementation_->previewMutex);
        return PreviewSize{implementation_->previewWidth, implementation_->previewHeight};
    }
    {
        std::lock_guard lock(implementation_->previewMutex);
        implementation_->previewWidth = width;
        implementation_->previewHeight = height;
        implementation_->previewIntervalNs =
            1'000'000'000ULL / static_cast<std::uint64_t>(std::max(1, std::min(framesPerSecond, 30)));
        implementation_->lastPreviewTimestamp = 0;
        implementation_->previewRunning = true;
    }
    video_scale_info scale{};
    scale.format = VIDEO_FORMAT_RGBA;
    scale.width = static_cast<std::uint32_t>(width);
    scale.height = static_cast<std::uint32_t>(height);
    scale.range = VIDEO_RANGE_FULL;
    scale.colorspace = VIDEO_CS_709;
    obs_add_raw_video_callback(&scale, &HandlePreviewFrame, implementation_.get());
    return PreviewSize{width, height};
}

bool LibObsGateway::SupportsSharedPreview() const {
    return true;
}

Result<SharedPreviewInfo> LibObsGateway::StartSharedPreview(unsigned long targetProcessId, SharedFrameHandler handler) {
    return implementation_->sharedPreview.Start(targetProcessId, std::move(handler));
}

void LibObsGateway::StopSharedPreview() {
    implementation_->sharedPreview.Stop();
}

void LibObsGateway::StopPreviewCapture() {
    bool encoded = false;
    {
        std::lock_guard lock(implementation_->previewMutex);
        if (!implementation_->previewRunning) {
            return;
        }
        implementation_->previewRunning = false;
        encoded = implementation_->previewEncoded;
    }
    if (encoded) {
        obs_output_force_stop(implementation_->previewOutput.get());
        implementation_->previewOutput.reset();
        implementation_->previewEncoder.reset();
        implementation_->previewEncoded = false;
    } else {
        obs_remove_raw_video_callback(&HandlePreviewFrame, implementation_.get());
    }
    std::lock_guard lock(implementation_->previewMutex);
    implementation_->previewHandler = nullptr;
    implementation_->previewEncoderRaw = nullptr;
}

}
