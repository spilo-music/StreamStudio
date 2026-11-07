#pragma once

#include <string>
#include <vector>

#include <nlohmann/json.hpp>

#include "StreamStudio/Core/Error.hpp"
#include "StreamStudio/Sources/ISourceChoiceProvider.hpp"

namespace StreamStudio {

struct SourceChoices {
    std::vector<SourceChoice> monitors;
    std::vector<SourceChoice> windows;
    std::vector<SourceChoice> cameras;
    std::vector<SourceChoice> audioInputs;
    std::vector<SourceChoice> audioOutputs;
};

class SourcePropertyCatalog {
public:
    bool IsKnownKind(const std::string& kind) const;

    std::vector<Protocol::PropertyDefinition> Definitions(const std::string& kind,
                                                          const SourceChoices& choices) const;

    std::vector<Protocol::PropertyDefinition> TransformDefinitions(const std::string& kind) const;

    nlohmann::json NativeDefaultOverrides(const std::string& kind) const;

    static nlohmann::json Defaults(const std::vector<Protocol::PropertyDefinition>& definitions);

    static Status Validate(const std::vector<Protocol::PropertyDefinition>& definitions,
                           const nlohmann::json& values);
};

}
