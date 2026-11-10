#pragma once

#include <nlohmann/json.hpp>
#include <string>
#include <vector>

#include "StreamStudio/Core/Error.hpp"

namespace StreamStudio {

struct AudioFilterNumber {
    std::string key;
    double minimum{0.0};
    double maximum{0.0};
    double defaultValue{0.0};
};

struct AudioFilterDefinition {
    std::string kind;
    std::string obsId;
    std::vector<AudioFilterNumber> numbers;
    bool hasMethod{false};
};

class AudioFilterCatalog {
public:
    static const std::vector<AudioFilterDefinition>& All();
    static const AudioFilterDefinition* Find(const std::string& kind);
    static nlohmann::json Defaults(const AudioFilterDefinition& definition);
    static Result<nlohmann::json> Normalize(const AudioFilterDefinition& definition, const nlohmann::json& values);
};

}
