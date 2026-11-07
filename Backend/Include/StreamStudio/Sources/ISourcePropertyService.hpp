#pragma once

#include <string>

#include <nlohmann/json.hpp>

#include "StreamStudio/Core/Error.hpp"

namespace StreamStudio {

class ISourcePropertyService {
public:
    virtual ~ISourcePropertyService() = default;

    virtual Result<nlohmann::json> DefaultsFor(const std::string& kind) const = 0;
    virtual Result<Protocol::SourceGetPropertiesResponse> Describe(const std::string& sceneName,
                                                                   const std::string& sourceName) const = 0;
    virtual Result<Protocol::SourceSetPropertiesResponse> Apply(const std::string& sceneName,
                                                                const std::string& sourceName,
                                                                const nlohmann::json& values) = 0;
};

}
