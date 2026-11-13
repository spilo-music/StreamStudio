#include "StreamStudio/Obs/SimulatedObsGateway.hpp"

#include <algorithm>
#include <cmath>
#include <set>

#include "StreamStudio/Scenes/SceneNesting.hpp"

namespace StreamStudio {

Status SimulatedObsGateway::Initialize(const ObsSettings& settings) {
    std::lock_guard lock(mutex_);
    settings_ = settings;
    initialized_ = true;
    initializedAt_ = Clock::now();
    scenes_["Main Scene"] = {};
    sceneOrder_.push_back("Main Scene");
    activeScene_ = "Main Scene";
    audioChannels_["Desktop Audio"] = Protocol::AudioChannelInfo{"Desktop Audio", 1.0, false, "default",
                                                                 Protocol::AudioDeviceKind::Output};
    audioChannels_["Microphone"] =
        Protocol::AudioChannelInfo{"Microphone", 1.0, false, "default", Protocol::AudioDeviceKind::Input};
    return {};
}

void SimulatedObsGateway::Shutdown() {
    std::lock_guard lock(mutex_);
    activeStream_.reset();
    recording_ = false;
    previewThread_ = std::jthread();
    scenes_.clear();
    sceneOrder_.clear();
    audioChannels_.clear();
    streamEventHandler_ = nullptr;
    initialized_ = false;
}

bool SimulatedObsGateway::IsRealObs() const {
    return false;
}

Status SimulatedObsGateway::CreateScene(const std::string& name) {
    std::lock_guard lock(mutex_);
    if (scenes_.contains(name)) {
        return Fail(Protocol::ErrorCode::AlreadyExists, "scene already exists: " + name);
    }
    scenes_[name] = {};
    sceneOrder_.push_back(name);
    if (activeScene_.empty()) {
        activeScene_ = name;
    }
    return {};
}

Status SimulatedObsGateway::RemoveScene(const std::string& name) {
    std::lock_guard lock(mutex_);
    if (scenes_.erase(name) == 0) {
        return Fail(Protocol::ErrorCode::NotFound, "scene not found: " + name);
    }
    std::erase(sceneOrder_, name);
    for (auto& [sceneName, sources] : scenes_) {
        std::erase_if(sources, [&name](const SimulatedSource& source) {
            return source.kind == SceneSourceKind && source.name == name;
        });
    }
    if (activeScene_ == name) {
        activeScene_ = sceneOrder_.empty() ? std::string() : sceneOrder_.front();
    }
    return {};
}

Status SimulatedObsGateway::RenameScene(const std::string& name, const std::string& newName) {
    std::lock_guard lock(mutex_);
    const auto found = scenes_.find(name);
    if (found == scenes_.end()) {
        return Fail(Protocol::ErrorCode::NotFound, "scene not found: " + name);
    }
    if (name == newName) {
        return {};
    }
    if (scenes_.contains(newName)) {
        return Fail(Protocol::ErrorCode::AlreadyExists, "scene already exists: " + newName);
    }
    auto node = scenes_.extract(found);
    node.key() = newName;
    scenes_.insert(std::move(node));
    std::ranges::replace(sceneOrder_, name, newName);
    for (auto& [sceneName, sources] : scenes_) {
        for (auto& source : sources) {
            if (source.kind == SceneSourceKind && source.name == name) {
                source.name = newName;
            }
        }
    }
    if (activeScene_ == name) {
        activeScene_ = newName;
    }
    return {};
}

Status SimulatedObsGateway::ActivateScene(const std::string& name) {
    std::lock_guard lock(mutex_);
    if (!scenes_.contains(name)) {
        return Fail(Protocol::ErrorCode::NotFound, "scene not found: " + name);
    }
    activeScene_ = name;
    return {};
}

std::vector<Protocol::SceneInfo> SimulatedObsGateway::ListScenes() const {
    std::lock_guard lock(mutex_);
    std::vector<Protocol::SceneInfo> result;
    for (const auto& name : sceneOrder_) {
        if (scenes_.contains(name)) {
            result.push_back(Protocol::SceneInfo{name, name == activeScene_});
        }
    }
    return result;
}

Status SimulatedObsGateway::ReorderScenes(const std::vector<std::string>& topFirst) {
    std::lock_guard lock(mutex_);
    if (topFirst.size() != scenes_.size()) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "the order must list every scene");
    }
    std::set<std::string> seen;
    for (const auto& name : topFirst) {
        if (!scenes_.contains(name)) {
            return Fail(Protocol::ErrorCode::NotFound, "scene not found: " + name);
        }
        if (!seen.insert(name).second) {
            return Fail(Protocol::ErrorCode::InvalidPayload, "duplicate scene in the order: " + name);
        }
    }
    sceneOrder_ = topFirst;
    return {};
}

namespace {

template <typename Scenes>
auto* FindSource(Scenes& scenes, const std::string& sceneName, const std::string& sourceName) {
    using SourcePointer = decltype(&scenes.begin()->second.front());
    const auto scene = scenes.find(sceneName);
    if (scene == scenes.end()) {
        return SourcePointer{nullptr};
    }
    const auto found = std::find_if(scene->second.begin(), scene->second.end(),
                                    [&sourceName](const auto& source) { return source.name == sourceName; });
    return found == scene->second.end() ? SourcePointer{nullptr} : &*found;
}

}

Status SimulatedObsGateway::AddSource(const std::string& sceneName, const std::string& sourceName,
                                      const std::string& kind) {
    std::lock_guard lock(mutex_);
    const auto scene = scenes_.find(sceneName);
    if (scene == scenes_.end()) {
        return Fail(Protocol::ErrorCode::NotFound, "scene not found: " + sceneName);
    }
    if (FindSource(scenes_, sceneName, sourceName) != nullptr) {
        return Fail(Protocol::ErrorCode::AlreadyExists, "source already exists: " + sourceName);
    }
    if (kind == SceneSourceKind) {
        if (!scenes_.contains(sourceName)) {
            return Fail(Protocol::ErrorCode::NotFound, "scene not found: " + sourceName);
        }
        const auto nested = [this](const std::string& name) {
            std::vector<std::string> children;
            const auto found = scenes_.find(name);
            if (found != scenes_.end()) {
                for (const auto& source : found->second) {
                    if (source.kind == SceneSourceKind) {
                        children.push_back(source.name);
                    }
                }
            }
            return children;
        };
        if (CreatesSceneCycle(sceneName, sourceName, nested)) {
            return Fail(Protocol::ErrorCode::InvalidPayload, "a scene cannot contain itself: " + sourceName);
        }
    }
    scene->second.insert(scene->second.begin(), SimulatedSource{sourceName, kind, true, false, nlohmann::json::object()});
    return {};
}

Status SimulatedObsGateway::RemoveSource(const std::string& sceneName, const std::string& sourceName) {
    std::lock_guard lock(mutex_);
    const auto scene = scenes_.find(sceneName);
    if (scene == scenes_.end()) {
        return Fail(Protocol::ErrorCode::NotFound, "scene not found: " + sceneName);
    }
    const auto removed = std::erase_if(scene->second, [&sourceName](const SimulatedSource& source) {
        return source.name == sourceName;
    });
    if (removed == 0) {
        return Fail(Protocol::ErrorCode::NotFound, "source not found: " + sourceName);
    }
    return {};
}

Status SimulatedObsGateway::RenameSource(const std::string& sceneName, const std::string& sourceName,
                                         const std::string& newName) {
    std::lock_guard lock(mutex_);
    if (newName.empty()) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "source name must not be empty");
    }
    auto* source = FindSource(scenes_, sceneName, sourceName);
    if (source == nullptr) {
        return Fail(Protocol::ErrorCode::NotFound, "source not found: " + sourceName);
    }
    if (sourceName == newName) {
        return {};
    }
    if (FindSource(scenes_, sceneName, newName) != nullptr) {
        return Fail(Protocol::ErrorCode::AlreadyExists, "source already exists: " + newName);
    }
    source->name = newName;
    return {};
}

Result<std::vector<Protocol::SourceInfo>> SimulatedObsGateway::ListSources(const std::string& sceneName) const {
    std::lock_guard lock(mutex_);
    const auto scene = scenes_.find(sceneName);
    if (scene == scenes_.end()) {
        return Fail(Protocol::ErrorCode::NotFound, "scene not found: " + sceneName);
    }
    std::vector<Protocol::SourceInfo> result;
    for (const auto& source : scene->second) {
        result.push_back(Protocol::SourceInfo{source.name, source.kind, source.visible, source.locked});
    }
    return result;
}

Result<nlohmann::json> SimulatedObsGateway::GetSourceSettings(const std::string& sceneName,
                                                              const std::string& sourceName) const {
    std::lock_guard lock(mutex_);
    const auto* source = FindSource(scenes_, sceneName, sourceName);
    if (source == nullptr) {
        return Fail(Protocol::ErrorCode::NotFound, "source not found: " + sourceName);
    }
    return source->settings;
}

Status SimulatedObsGateway::UpdateSourceSettings(const std::string& sceneName, const std::string& sourceName,
                                                 const nlohmann::json& settings) {
    std::lock_guard lock(mutex_);
    auto* source = FindSource(scenes_, sceneName, sourceName);
    if (source == nullptr) {
        return Fail(Protocol::ErrorCode::NotFound, "source not found: " + sourceName);
    }
    for (const auto& [key, value] : settings.items()) {
        source->settings[key] = value;
    }
    return {};
}

Result<IObsGateway::NativeDefinitions> SimulatedObsGateway::DescribeKindProperties(const std::string&) const {
    return NativeDefinitions{};
}

Result<IObsGateway::NativeDefinitions> SimulatedObsGateway::DescribeSourceProperties(const std::string&,
                                                                                      const std::string&) const {
    return NativeDefinitions{};
}

Result<Protocol::SourceGetLayoutResponse> SimulatedObsGateway::GetSceneLayout(const std::string& sceneName) const {
    std::lock_guard lock(mutex_);
    const auto scene = scenes_.find(sceneName);
    if (scene == scenes_.end()) {
        return Fail(Protocol::ErrorCode::NotFound, "scene not found: " + sceneName);
    }
    Protocol::SourceGetLayoutResponse layout{videoConfiguration_.baseWidth, videoConfiguration_.baseHeight, {}};
    for (const auto& source : scene->second) {
        layout.items.push_back(Protocol::SourceLayoutItem{source.name, source.x, source.y, source.width,
                                                          source.height, 0.0, source.visible, source.locked});
    }
    return layout;
}

Status SimulatedObsGateway::SetSourceGeometry(const std::string& sceneName, const std::string& sourceName, double x,
                                              double y, double width, double height) {
    std::lock_guard lock(mutex_);
    auto* source = FindSource(scenes_, sceneName, sourceName);
    if (source == nullptr) {
        return Fail(Protocol::ErrorCode::NotFound, "source not found: " + sourceName);
    }
    source->x = x;
    source->y = y;
    source->width = width;
    source->height = height;
    return {};
}

Status SimulatedObsGateway::SetSourceFlags(const std::string& sceneName, const std::string& sourceName,
                                           bool visible, bool locked) {
    std::lock_guard lock(mutex_);
    auto* source = FindSource(scenes_, sceneName, sourceName);
    if (source == nullptr) {
        return Fail(Protocol::ErrorCode::NotFound, "source not found: " + sourceName);
    }
    source->visible = visible;
    source->locked = locked;
    return {};
}

Status SimulatedObsGateway::ConfigureOutput(const OutputConfiguration& configuration) {
    std::lock_guard lock(mutex_);
    outputConfiguration_ = configuration;
    return {};
}

Result<Protocol::VideoConfigureResponse> SimulatedObsGateway::ConfigureVideo(const VideoConfiguration& configuration) {
    std::lock_guard lock(mutex_);
    if (activeStream_ || recording_) {
        return Fail(Protocol::ErrorCode::InvalidState, "stop streaming and recording before changing the video settings");
    }
    videoConfiguration_ = configuration;
    return Protocol::VideoConfigureResponse{configuration.baseWidth, configuration.baseHeight, false};
}

Status SimulatedObsGateway::StartStream(const StreamTarget& target) {
    StreamEventHandler handler;
    StreamTarget normalized = target;
    if (normalized.destinations.empty()) {
        normalized.destinations.push_back(
            StreamDestinationTarget{"default", target.protocol, target.url, target.key});
    }
    {
        std::lock_guard lock(mutex_);
        if (failStreamStart_) {
            return Fail(Protocol::ErrorCode::ObsFailure, "simulated stream start failure");
        }
        activeStream_ = normalized;
        streamStartedAt_ = Clock::now();
        handler = streamEventHandler_;
    }
    if (handler) {
        for (const auto& destination : normalized.destinations) {
            handler(StreamDestinationEvent{destination.id, StreamEventKind::Started, false, false, ""});
        }
    }
    return {};
}

Status SimulatedObsGateway::StopStream() {
    std::lock_guard lock(mutex_);
    activeStream_.reset();
    return {};
}

void SimulatedObsGateway::SetStreamEventHandler(StreamEventHandler handler) {
    std::lock_guard lock(mutex_);
    streamEventHandler_ = std::move(handler);
}

Status SimulatedObsGateway::StartRecording(const std::filesystem::path&) {
    std::lock_guard lock(mutex_);
    recording_ = true;
    return {};
}

Status SimulatedObsGateway::StopRecording() {
    std::lock_guard lock(mutex_);
    recording_ = false;
    return {};
}

std::vector<Protocol::AudioChannelInfo> SimulatedObsGateway::ListAudioChannels() const {
    std::lock_guard lock(mutex_);
    std::vector<Protocol::AudioChannelInfo> result;
    for (const auto& [name, channel] : audioChannels_) {
        result.push_back(channel);
    }
    return result;
}

Status SimulatedObsGateway::SetAudioVolume(const std::string& name, double volume) {
    std::lock_guard lock(mutex_);
    const auto channel = audioChannels_.find(name);
    if (channel == audioChannels_.end()) {
        return Fail(Protocol::ErrorCode::NotFound, "audio channel not found: " + name);
    }
    channel->second.volume = volume;
    return {};
}

Result<std::vector<Protocol::AudioFilterInfo>> SimulatedObsGateway::ListAudioFilters(const std::string& name) const {
    std::lock_guard lock(mutex_);
    if (!audioChannels_.contains(name)) {
        return Fail(Protocol::ErrorCode::NotFound, "audio channel not found: " + name);
    }
    std::vector<Protocol::AudioFilterInfo> result;
    const auto found = audioFilters_.find(name);
    if (found != audioFilters_.end()) {
        for (const auto& [kind, info] : found->second) {
            result.push_back(info);
        }
    }
    return result;
}

Status SimulatedObsGateway::SetAudioFilter(const std::string& name, const std::string& kind, bool enabled,
                                           const nlohmann::json& values) {
    std::lock_guard lock(mutex_);
    if (!audioChannels_.contains(name)) {
        return Fail(Protocol::ErrorCode::NotFound, "audio channel not found: " + name);
    }
    audioFilters_[name][kind] = Protocol::AudioFilterInfo{kind, enabled, values};
    return {};
}

Status SimulatedObsGateway::SetTransition(const std::string& kind, int durationMs) {
    std::lock_guard lock(mutex_);
    transition_ = Protocol::SceneGetTransitionResponse{kind, durationMs};
    return {};
}

Protocol::SceneGetTransitionResponse SimulatedObsGateway::GetTransition() const {
    std::lock_guard lock(mutex_);
    return transition_;
}

Status SimulatedObsGateway::SetAudioSyncOffset(const std::string& name, int offsetMs) {
    std::lock_guard lock(mutex_);
    const auto channel = audioChannels_.find(name);
    if (channel == audioChannels_.end()) {
        return Fail(Protocol::ErrorCode::NotFound, "audio channel not found: " + name);
    }
    channel->second.syncOffsetMs = offsetMs;
    return {};
}

Status SimulatedObsGateway::SetAudioMonitoring(const std::string& name, bool enabled) {
    std::lock_guard lock(mutex_);
    const auto channel = audioChannels_.find(name);
    if (channel == audioChannels_.end()) {
        return Fail(Protocol::ErrorCode::NotFound, "audio channel not found: " + name);
    }
    channel->second.monitoring = enabled;
    return {};
}

Status SimulatedObsGateway::ReorderSources(const std::string& sceneName, const std::vector<std::string>& topFirst) {
    std::lock_guard lock(mutex_);
    const auto scene = scenes_.find(sceneName);
    if (scene == scenes_.end()) {
        return Fail(Protocol::ErrorCode::NotFound, "scene not found: " + sceneName);
    }
    if (topFirst.size() != scene->second.size()) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "the order must list every source of the scene");
    }
    std::vector<SimulatedSource> ordered;
    for (const auto& name : topFirst) {
        const auto found = std::find_if(scene->second.begin(), scene->second.end(),
                                        [&name](const SimulatedSource& source) { return source.name == name; });
        if (found == scene->second.end()) {
            return Fail(Protocol::ErrorCode::NotFound, "source not found: " + name);
        }
        if (std::any_of(ordered.begin(), ordered.end(),
                        [&name](const SimulatedSource& source) { return source.name == name; })) {
            return Fail(Protocol::ErrorCode::InvalidPayload, "duplicate source in the order: " + name);
        }
        ordered.push_back(*found);
    }
    scene->second = std::move(ordered);
    return {};
}

Status SimulatedObsGateway::SetAudioMuted(const std::string& name, bool muted) {
    std::lock_guard lock(mutex_);
    const auto channel = audioChannels_.find(name);
    if (channel == audioChannels_.end()) {
        return Fail(Protocol::ErrorCode::NotFound, "audio channel not found: " + name);
    }
    channel->second.muted = muted;
    return {};
}

std::vector<Protocol::AudioLevel> SimulatedObsGateway::ReadAudioLevels() const {
    constexpr double kSilenceDb = -100.0;
    std::lock_guard lock(mutex_);
    std::vector<Protocol::AudioLevel> result;
    if (!initialized_) {
        return result;
    }
    const double seconds = std::chrono::duration<double>(Clock::now() - initializedAt_).count();
    int index = 0;
    for (const auto& [name, channel] : audioChannels_) {
        double rms = kSilenceDb;
        double peak = kSilenceDb;
        if (!channel.muted && channel.volume > 0.0) {
            const double phase = seconds * (1.3 + 0.7 * index) + index * 2.1;
            const double envelope = 0.5 + 0.5 * std::sin(phase) * std::sin(phase * 0.37 + 1.0);
            const double gain = 20.0 * std::log10(channel.volume);
            rms = std::clamp(-38.0 + 22.0 * envelope + gain, kSilenceDb, 0.0);
            peak = std::clamp(rms + 5.0 + 4.0 * std::fabs(std::sin(phase * 7.3)), kSilenceDb, 0.0);
        }
        result.push_back(Protocol::AudioLevel{name, peak, rms});
        ++index;
    }
    return result;
}

Status SimulatedObsGateway::SetAudioDevice(const std::string& name, const std::string& deviceId) {
    std::lock_guard lock(mutex_);
    const auto channel = audioChannels_.find(name);
    if (channel == audioChannels_.end()) {
        return Fail(Protocol::ErrorCode::NotFound, "audio channel not found: " + name);
    }
    channel->second.deviceId = deviceId;
    return {};
}

OutputCounters SimulatedObsGateway::ReadCounters() const {
    std::lock_guard lock(mutex_);
    OutputCounters counters;
    if (!initialized_) {
        return counters;
    }
    const auto now = Clock::now();
    const double elapsed = std::chrono::duration<double>(now - initializedAt_).count();
    counters.framesPerSecond = static_cast<double>(settings_.framesPerSecond);
    counters.totalFrames = static_cast<std::uint64_t>(elapsed * settings_.framesPerSecond);
    if (activeStream_) {
        const double streamElapsed = std::chrono::duration<double>(now - streamStartedAt_).count();
        counters.streamedBytes =
            static_cast<std::uint64_t>(streamElapsed * activeStream_->bitrateKbps * 125.0);
    }
    return counters;
}


Result<PreviewSize> SimulatedObsGateway::StartPreviewCapture(int width, int framesPerSecond,
                                                                     PreviewFrameHandler handler) {
    std::lock_guard lock(mutex_);
    if (!initialized_) {
        return Fail(Protocol::ErrorCode::InvalidState, "gateway is not initialized");
    }
    if (previewThread_.joinable()) {
        return Fail(Protocol::ErrorCode::InvalidState, "preview is already running");
    }
    width = std::min(width, 640);
    framesPerSecond = std::min(framesPerSecond, 30);
    const int height =
        std::max(2, (width * static_cast<int>(settings_.height) / static_cast<int>(settings_.width)) & ~1);
    previewThread_ = std::jthread([width, height, framesPerSecond, handler = std::move(handler)](std::stop_token stop) {
        std::vector<std::uint8_t> pixels(static_cast<std::size_t>(width) * static_cast<std::size_t>(height) * 4);
        const auto interval = std::chrono::milliseconds(1000 / std::max(1, framesPerSecond));
        std::uint64_t tick = 0;
        while (!stop.stop_requested()) {
            const int bar = static_cast<int>((tick * 8) % static_cast<std::uint64_t>(width));
            for (int y = 0; y < height; ++y) {
                for (int x = 0; x < width; ++x) {
                    std::uint8_t* pixel = pixels.data() + (static_cast<std::size_t>(y) * width + x) * 4;
                    const bool onBar = std::abs(x - bar) < 6;
                    pixel[0] = onBar ? 255 : static_cast<std::uint8_t>(x * 200 / width);
                    pixel[1] = onBar ? 255 : static_cast<std::uint8_t>(y * 200 / height);
                    pixel[2] = onBar ? 255 : 110;
                    pixel[3] = 255;
                }
            }
            const std::size_t stride = static_cast<std::size_t>(width) * 4;
            handler(PreviewFrame{PreviewFrameKind::RawRgba, width, height, stride, pixels.data(),
                                 stride * static_cast<std::size_t>(height), false, 0});
            ++tick;
            std::this_thread::sleep_for(interval);
        }
    });
    return PreviewSize{width, height};
}

void SimulatedObsGateway::StopPreviewCapture() {
    std::jthread thread;
    {
        std::lock_guard lock(mutex_);
        thread = std::move(previewThread_);
    }
}

void SimulatedObsGateway::SimulateConnectionLoss(const std::string& destination) {
    StreamEventHandler handler;
    std::vector<std::string> lost;
    {
        std::lock_guard lock(mutex_);
        if (!activeStream_) {
            return;
        }
        auto& active = activeStream_->destinations;
        for (auto it = active.begin(); it != active.end();) {
            if (destination.empty() || it->id == destination) {
                lost.push_back(it->id);
                it = active.erase(it);
            } else {
                ++it;
            }
        }
        if (active.empty()) {
            activeStream_.reset();
        }
        handler = streamEventHandler_;
    }
    if (handler) {
        for (const auto& id : lost) {
            handler(StreamDestinationEvent{id, StreamEventKind::Stopped, false, false, "simulated connection loss"});
        }
    }
}

void SimulatedObsGateway::SetStartStreamFailure(bool shouldFail) {
    std::lock_guard lock(mutex_);
    failStreamStart_ = shouldFail;
}

}
