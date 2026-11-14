#include "StreamStudio/Audio/AudioFilterCatalog.hpp"

#include <algorithm>
#include <cmath>

namespace StreamStudio {

const std::vector<AudioFilterDefinition>& AudioFilterCatalog::All() {
    static const std::vector<AudioFilterDefinition> definitions = {
        {"noise_suppress", "noise_suppress_filter_v2", {{"suppress_level", -60.0, 0.0, -30.0}}, true},
        {"noise_gate",
         "noise_gate_filter",
         {{"open_threshold", -96.0, 0.0, -26.0},
          {"close_threshold", -96.0, 0.0, -32.0},
          {"attack_time", 0.0, 500.0, 25.0},
          {"hold_time", 0.0, 1000.0, 200.0},
          {"release_time", 0.0, 1000.0, 150.0}},
         false},
        {"compressor",
         "compressor_filter",
         {{"ratio", 1.0, 32.0, 10.0},
          {"threshold", -60.0, 0.0, -18.0},
          {"attack_time", 1.0, 500.0, 6.0},
          {"release_time", 1.0, 1000.0, 60.0},
          {"output_gain", -32.0, 32.0, 0.0}},
         false},
        {"limiter",
         "limiter_filter",
         {{"threshold", -60.0, 0.0, -6.0}, {"release_time", 1.0, 1000.0, 60.0}},
         false},
    };
    return definitions;
}

const AudioFilterDefinition* AudioFilterCatalog::Find(const std::string& kind) {
    const auto& all = All();
    const auto found = std::find_if(all.begin(), all.end(),
                                    [&kind](const AudioFilterDefinition& definition) { return definition.kind == kind; });
    return found == all.end() ? nullptr : &*found;
}

nlohmann::json AudioFilterCatalog::Defaults(const AudioFilterDefinition& definition) {
    nlohmann::json values = nlohmann::json::object();
    for (const auto& number : definition.numbers) {
        values[number.key] = number.defaultValue;
    }
    if (definition.hasMethod) {
        values["method"] = "rnnoise";
    }
    return values;
}

Result<nlohmann::json> AudioFilterCatalog::Normalize(const AudioFilterDefinition& definition,
                                                     const nlohmann::json& values) {
    if (!values.is_object()) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "filter values must be an object");
    }
    nlohmann::json result = Defaults(definition);
    for (const auto& [key, value] : values.items()) {
        if (key == "method" && definition.hasMethod) {
            if (!value.is_string() || (value != "rnnoise" && value != "speex")) {
                return Fail(Protocol::ErrorCode::InvalidPayload, "method must be rnnoise or speex");
            }
            result["method"] = value;
            continue;
        }
        const auto number = std::find_if(definition.numbers.begin(), definition.numbers.end(),
                                         [&key](const AudioFilterNumber& entry) { return entry.key == key; });
        if (number == definition.numbers.end()) {
            return Fail(Protocol::ErrorCode::InvalidPayload, "unknown filter setting: " + key);
        }
        if (!value.is_number()) {
            return Fail(Protocol::ErrorCode::InvalidPayload, key + " must be a number");
        }
        const double amount = value.get<double>();
        if (!std::isfinite(amount) || amount < number->minimum || amount > number->maximum) {
            return Fail(Protocol::ErrorCode::InvalidPayload, key + " is out of range");
        }
        result[key] = amount;
    }
    if (definition.kind == "noise_gate" && result["close_threshold"].get<double>() > result["open_threshold"].get<double>()) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "the close threshold cannot be above the open threshold");
    }
    return result;
}

}
