#include "StreamStudio/Sources/SourcePropertyService.hpp"

#include <algorithm>

#include "StreamStudio/Sources/NativeValueCodec.hpp"

namespace StreamStudio {

SourcePropertyService::SourcePropertyService(IObsGateway& gateway, const ISourceChoiceProvider& choices,
                                             const IAudioDeviceEnumerator& audioDevices)
    : gateway_(gateway), choices_(choices), audioDevices_(audioDevices) {}

SourceChoices SourcePropertyService::CollectChoices() const {
    SourceChoices collected;
    collected.monitors = choices_.Monitors();
    collected.windows = choices_.Windows();
    collected.cameras = choices_.Cameras();
    collected.audioInputs.push_back(SourceChoice{"default", "Default"});
    collected.audioOutputs.push_back(SourceChoice{"default", "Default"});
    if (const auto devices = audioDevices_.Enumerate()) {
        for (const auto& device : *devices) {
            if (device.kind == Protocol::AudioDeviceKind::Input) {
                collected.audioInputs.push_back(SourceChoice{device.id, device.name});
            } else if (device.isMonitor) {
                collected.audioOutputs.push_back(SourceChoice{device.id, device.name});
            }
        }
    }
    return collected;
}

Result<std::string> SourcePropertyService::KindOf(const std::string& sceneName,
                                                  const std::string& sourceName) const {
    const auto sources = gateway_.ListSources(sceneName);
    if (!sources) {
        return std::unexpected(sources.error());
    }
    const auto found = std::find_if(sources->begin(), sources->end(),
                                    [&sourceName](const Protocol::SourceInfo& info) {
                                        return info.name == sourceName;
                                    });
    if (found == sources->end()) {
        return Fail(Protocol::ErrorCode::NotFound, "source not found: " + sourceName);
    }
    return found->kind;
}

Result<SourcePropertyService::ResolvedDefinitions> SourcePropertyService::Resolve(
    const std::string& kind, const std::string& sceneName, const std::string& sourceName) const {
    const auto native = sceneName.empty() ? gateway_.DescribeKindProperties(kind)
                                          : gateway_.DescribeSourceProperties(sceneName, sourceName);
    if (!native) {
        return std::unexpected(native.error());
    }
    ResolvedDefinitions resolved;
    if (native->has_value()) {
        resolved.native = true;
        resolved.definitions = **native;
        auto transform = catalog_.TransformDefinitions(kind);
        resolved.definitions.insert(resolved.definitions.end(), std::make_move_iterator(transform.begin()),
                                    std::make_move_iterator(transform.end()));
    } else {
        resolved.definitions = catalog_.Definitions(kind, CollectChoices());
    }
    return resolved;
}

nlohmann::json SourcePropertyService::SmartDefaults(const std::vector<Protocol::PropertyDefinition>& definitions) {
    nlohmann::json values = SourcePropertyCatalog::Defaults(definitions);
    for (const auto& definition : definitions) {
        if (definition.type != Protocol::PropertyType::List || definition.allowCustomValue ||
            definition.options.empty()) {
            continue;
        }
        const auto& current = values[definition.key];
        const bool valid = std::any_of(definition.options.begin(), definition.options.end(),
                                       [&current](const Protocol::PropertyOption& option) {
                                           return option.value == current;
                                       });
        if (valid) {
            continue;
        }
        const auto primary = std::find_if(definition.options.begin(), definition.options.end(),
                                          [](const Protocol::PropertyOption& option) {
                                              return option.label.find("(Primary Monitor)") != std::string::npos;
                                          });
        values[definition.key] = primary != definition.options.end() ? primary->value
                                                                     : definition.options.front().value;
    }
    return values;
}

Result<nlohmann::json> SourcePropertyService::CurrentValues(const ResolvedDefinitions& resolved,
                                                            const std::string& sceneName,
                                                            const std::string& sourceName) const {
    const auto stored = gateway_.GetSourceSettings(sceneName, sourceName);
    if (!stored) {
        return std::unexpected(stored.error());
    }
    const nlohmann::json current =
        resolved.native ? NativeValueCodec::ToUi(resolved.definitions, *stored) : *stored;
    nlohmann::json values = SmartDefaults(resolved.definitions);
    for (const auto& definition : resolved.definitions) {
        if (current.is_object() && current.contains(definition.key) && !current[definition.key].is_null()) {
            values[definition.key] = current[definition.key];
        }
    }
    return values;
}

Result<nlohmann::json> SourcePropertyService::DefaultsFor(const std::string& kind) const {
    if (!catalog_.IsKnownKind(kind)) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "unknown source kind: " + kind);
    }
    const auto resolved = Resolve(kind, {}, {});
    if (!resolved) {
        return std::unexpected(resolved.error());
    }
    nlohmann::json defaults = SmartDefaults(resolved->definitions);
    if (resolved->native) {
        for (const auto& [key, value] : catalog_.NativeDefaultOverrides(kind).items()) {
            if (defaults.contains(key)) {
                defaults[key] = value;
            }
        }
        return NativeValueCodec::ToNative(resolved->definitions, defaults, nlohmann::json::object());
    }
    return defaults;
}

Result<Protocol::SourceGetPropertiesResponse> SourcePropertyService::Describe(
    const std::string& sceneName, const std::string& sourceName) const {
    const auto kind = KindOf(sceneName, sourceName);
    if (!kind) {
        return std::unexpected(kind.error());
    }
    auto resolved = Resolve(*kind, sceneName, sourceName);
    if (!resolved) {
        return std::unexpected(resolved.error());
    }
    auto values = CurrentValues(*resolved, sceneName, sourceName);
    if (!values) {
        return std::unexpected(values.error());
    }
    return Protocol::SourceGetPropertiesResponse{*kind, std::move(resolved->definitions), std::move(*values)};
}

Result<Protocol::SourceSetPropertiesResponse> SourcePropertyService::Apply(const std::string& sceneName,
                                                                           const std::string& sourceName,
                                                                           const nlohmann::json& values) {
    const auto kind = KindOf(sceneName, sourceName);
    if (!kind) {
        return std::unexpected(kind.error());
    }
    const auto resolved = Resolve(*kind, sceneName, sourceName);
    if (!resolved) {
        return std::unexpected(resolved.error());
    }
    if (auto status = SourcePropertyCatalog::Validate(resolved->definitions, values); !status) {
        return std::unexpected(status.error());
    }
    nlohmann::json payload = values;
    if (resolved->native) {
        const auto currentNative = gateway_.GetSourceSettings(sceneName, sourceName);
        if (!currentNative) {
            return std::unexpected(currentNative.error());
        }
        payload = NativeValueCodec::ToNative(resolved->definitions, values, *currentNative);
    }
    if (auto status = gateway_.UpdateSourceSettings(sceneName, sourceName, payload); !status) {
        return std::unexpected(status.error());
    }
    auto merged = CurrentValues(*resolved, sceneName, sourceName);
    if (!merged) {
        return std::unexpected(merged.error());
    }
    return Protocol::SourceSetPropertiesResponse{std::move(*merged)};
}

}
