#include "StreamStudio/Collections/SceneCollectionService.hpp"

#include <algorithm>
#include <array>
#include <set>

#include "StreamStudio/Audio/AudioFilterCatalog.hpp"

namespace StreamStudio {

namespace {

constexpr int FormatVersion = 1;
constexpr int AudioSchema = 2;
constexpr std::size_t MaximumScenes = 200;
constexpr std::size_t MaximumSourcesPerScene = 500;
constexpr std::size_t MaximumNameBytes = 256;

constexpr std::array<std::string_view, 19> MutatingCommands = {
    "Scene.Create",       "Scene.Remove",        "Scene.Activate",   "Scene.Rename",     "Scene.SetOrder",
    "Source.Add",         "Source.Remove",       "Source.Rename",    "Source.SetProperties", "Source.SetFlags",
    "Source.SetGeometry", "Source.SetOrder",     "Audio.SetVolume",  "Audio.SetMuted",   "Audio.SetMonitoring",
    "Audio.SetDevice",    "Audio.SetSyncOffset", "Audio.SetFilter",  "Scene.SetTransition"};

bool ValidName(const nlohmann::json& value) {
    return value.is_string() && !value.get_ref<const std::string&>().empty() &&
           value.get_ref<const std::string&>().size() <= MaximumNameBytes;
}

}

SceneCollectionService::SceneCollectionService(IObsGateway& gateway, SceneAudioProfiles& profiles,
                                               ICollectionStorage& storage, Logger& logger,
                                               std::chrono::milliseconds debounce)
    : gateway_(gateway), profiles_(profiles), storage_(storage), logger_(logger), debounce_(debounce) {
    worker_ = std::jthread([this](std::stop_token stopToken) { Run(stopToken); });
}

SceneCollectionService::~SceneCollectionService() {
    Stop();
}

void SceneCollectionService::Stop() {
    worker_.request_stop();
    wake_.notify_all();
    if (worker_.joinable()) {
        worker_.join();
    }
    bool pending = false;
    {
        std::lock_guard lock(mutex_);
        pending = dirty_;
        dirty_ = false;
    }
    if (pending) {
        if (auto status = SaveNow(); !status) {
            logger_.Warning("Collections", "final save failed: " + status.error().message);
        }
    }
}

void SceneCollectionService::Observe(std::string_view command) {
    if (std::find(MutatingCommands.begin(), MutatingCommands.end(), command) == MutatingCommands.end()) {
        return;
    }
    {
        std::lock_guard lock(mutex_);
        dirty_ = true;
        lastChange_ = std::chrono::steady_clock::now();
    }
    wake_.notify_all();
}

void SceneCollectionService::Run(std::stop_token stopToken) {
    while (!stopToken.stop_requested()) {
        {
            std::unique_lock lock(mutex_);
            if (!wake_.wait(lock, stopToken, [this] { return dirty_; })) {
                return;
            }
            while (!stopToken.stop_requested()) {
                const auto due = lastChange_ + debounce_;
                if (std::chrono::steady_clock::now() >= due) {
                    break;
                }
                wake_.wait_until(lock, stopToken, due, [] { return false; });
            }
            if (stopToken.stop_requested()) {
                return;
            }
            dirty_ = false;
        }
        if (auto status = SaveNow(); !status) {
            logger_.Warning("Collections", "autosave failed: " + status.error().message);
        }
    }
}

nlohmann::json SceneCollectionService::Snapshot() const {
    nlohmann::json scenes = nlohmann::json::array();
    std::string active;
    for (const auto& scene : gateway_.ListScenes()) {
        if (scene.isActive) {
            active = scene.name;
        }
        nlohmann::json sources = nlohmann::json::array();
        if (const auto listed = gateway_.ListSources(scene.name)) {
            for (const auto& source : *listed) {
                auto settings = gateway_.GetSourceSettings(scene.name, source.name);
                if (!settings) {
                    continue;
                }
                sources.push_back({{"name", source.name},
                                   {"kind", source.kind},
                                   {"visible", source.visible},
                                   {"locked", source.locked},
                                   {"settings", std::move(*settings)}});
            }
        }
        scenes.push_back({{"name", scene.name}, {"sources", std::move(sources)}});
    }
    nlohmann::json devices = nlohmann::json::object();
    nlohmann::json offsets = nlohmann::json::object();
    nlohmann::json filters = nlohmann::json::object();
    for (const auto& channel : gateway_.ListAudioChannels()) {
        devices[channel.name] = channel.deviceId;
        offsets[channel.name] = channel.syncOffsetMs;
        if (const auto stored = gateway_.ListAudioFilters(channel.name)) {
            for (const auto& filter : *stored) {
                filters[channel.name][filter.kind] = {{"enabled", filter.enabled}, {"values", filter.values}};
            }
        }
    }
    const Protocol::SceneGetTransitionResponse transition = gateway_.GetTransition();
    return {{"version", FormatVersion},
            {"activeScene", active},
            {"scenes", std::move(scenes)},
            {"audioSchema", AudioSchema},
            {"audioDevices", std::move(devices)},
            {"audioSyncOffsets", std::move(offsets)},
            {"audioFilters", std::move(filters)},
            {"transition", {{"kind", transition.kind}, {"durationMs", transition.durationMs}}},
            {"audioProfiles", profiles_.Export()}};
}

Status SceneCollectionService::SaveNow() {
    std::lock_guard lock(saveMutex_);
    const nlohmann::json document = Snapshot();
    return storage_.Write(document.dump(-1, ' ', false, nlohmann::json::error_handler_t::replace));
}

nlohmann::json SceneCollectionService::Validate(const nlohmann::json& document) {
    if (!document.is_object() || document.value("version", 0) != FormatVersion || !document.contains("scenes") ||
        !document["scenes"].is_array()) {
        return nullptr;
    }
    const auto& scenes = document["scenes"];
    if (scenes.empty() || scenes.size() > MaximumScenes) {
        return nullptr;
    }
    std::set<std::string> sceneNames;
    for (const auto& scene : scenes) {
        if (!scene.is_object() || !ValidName(scene.value("name", nlohmann::json())) ||
            !sceneNames.insert(scene["name"].get<std::string>()).second || !scene.contains("sources") ||
            !scene["sources"].is_array() || scene["sources"].size() > MaximumSourcesPerScene) {
            return nullptr;
        }
        std::set<std::string> sourceNames;
        for (const auto& source : scene["sources"]) {
            if (!source.is_object() || !ValidName(source.value("name", nlohmann::json())) ||
                !ValidName(source.value("kind", nlohmann::json())) ||
                !sourceNames.insert(source["name"].get<std::string>()).second ||
                !source.value("visible", nlohmann::json(true)).is_boolean() ||
                !source.value("locked", nlohmann::json(false)).is_boolean() ||
                !source.value("settings", nlohmann::json::object()).is_object()) {
                return nullptr;
            }
        }
    }
    return document;
}

Status SceneCollectionService::Apply(const nlohmann::json& document) {
    std::set<std::string> existing;
    for (const auto& scene : gateway_.ListScenes()) {
        existing.insert(scene.name);
    }
    std::set<std::string> saved;
    std::size_t skipped = 0;
    for (const auto& scene : document["scenes"]) {
        const std::string name = scene["name"].get<std::string>();
        saved.insert(name);
        if (!existing.contains(name)) {
            if (auto status = gateway_.CreateScene(name); !status) {
                return status;
            }
        }
    }
    for (const auto& scene : document["scenes"]) {
        const std::string name = scene["name"].get<std::string>();
        const auto& sources = scene["sources"];
        for (auto source = sources.rbegin(); source != sources.rend(); ++source) {
            const std::string sourceName = (*source)["name"].get<std::string>();
            if (auto status = gateway_.AddSource(name, sourceName, (*source)["kind"].get<std::string>()); !status) {
                ++skipped;
                continue;
            }
            const nlohmann::json settings = source->value("settings", nlohmann::json::object());
            if (!settings.empty()) {
                static_cast<void>(gateway_.UpdateSourceSettings(name, sourceName, settings));
            }
            static_cast<void>(gateway_.SetSourceFlags(name, sourceName, source->value("visible", true),
                                                      source->value("locked", false)));
        }
    }

    std::string active = document.value("activeScene", std::string());
    if (!saved.contains(active)) {
        active = document["scenes"].front()["name"].get<std::string>();
    }
    static_cast<void>(gateway_.ActivateScene(active));
    for (const auto& scene : gateway_.ListScenes()) {
        if (!saved.contains(scene.name)) {
            static_cast<void>(gateway_.RemoveScene(scene.name));
        }
    }

    if (document.contains("audioDevices") && document["audioDevices"].is_object()) {
        const bool legacy = document.value("audioSchema", 1) < AudioSchema;
        std::set<std::string> outputs;
        for (const auto& channel : gateway_.ListAudioChannels()) {
            if (channel.kind == Protocol::AudioDeviceKind::Output) {
                outputs.insert(channel.name);
            }
        }
        for (const auto& [channel, device] : document["audioDevices"].items()) {
            if (legacy && outputs.contains(channel)) {
                continue;
            }
            if (device.is_string()) {
                static_cast<void>(gateway_.SetAudioDevice(channel, device.get<std::string>()));
            }
        }
    }
    if (document.contains("audioSyncOffsets") && document["audioSyncOffsets"].is_object()) {
        for (const auto& [channel, offset] : document["audioSyncOffsets"].items()) {
            if (offset.is_number_integer() && offset.get<int>() >= 0 && offset.get<int>() <= 2000) {
                static_cast<void>(gateway_.SetAudioSyncOffset(channel, offset.get<int>()));
            }
        }
    }
    if (document.contains("audioFilters") && document["audioFilters"].is_object()) {
        for (const auto& [channel, kinds] : document["audioFilters"].items()) {
            if (!kinds.is_object()) {
                continue;
            }
            for (const auto& [kind, state] : kinds.items()) {
                const AudioFilterDefinition* definition = AudioFilterCatalog::Find(kind);
                if (definition == nullptr || !state.is_object() || !state.value("enabled", nlohmann::json(false)).is_boolean()) {
                    continue;
                }
                const auto values = AudioFilterCatalog::Normalize(*definition, state.value("values", nlohmann::json::object()));
                if (values) {
                    static_cast<void>(gateway_.SetAudioFilter(channel, kind, state.value("enabled", false), *values));
                }
            }
        }
    }
    if (document.contains("transition") && document["transition"].is_object()) {
        const auto& transition = document["transition"];
        const std::string kind = transition.value("kind", std::string("cut"));
        const int duration = transition.value("durationMs", 300);
        if ((kind == "cut" || kind == "fade" || kind == "slide" || kind == "swipe") && duration >= 50 && duration <= 5000) {
            static_cast<void>(gateway_.SetTransition(kind, duration));
        }
    }
    profiles_.Restore(document.value("audioProfiles", nlohmann::json::object()), active);

    logger_.Info("Collections", "restored " + std::to_string(saved.size()) + " scenes" +
                                    (skipped > 0 ? " (" + std::to_string(skipped) + " sources skipped)" : ""));
    return {};
}

Status SceneCollectionService::Restore() {
    const auto stored = storage_.Read();
    if (!stored) {
        logger_.Warning("Collections", "saved scenes were ignored: " + stored.error().message);
        return {};
    }
    if (!stored->has_value()) {
        return {};
    }
    try {
        const nlohmann::json document = nlohmann::json::parse(**stored, nullptr, false);
        const nlohmann::json valid = Validate(document);
        if (valid.is_null()) {
            logger_.Warning("Collections", "saved scenes were ignored: unexpected content");
            return {};
        }
        return Apply(valid);
    } catch (const std::exception&) {
        logger_.Warning("Collections", "saved scenes were ignored: unexpected content");
        return {};
    }
}

}
