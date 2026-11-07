#pragma once

#include <string>
#include <vector>

#include <nlohmann/json.hpp>

namespace StreamStudio {

struct SourceChoice {
    nlohmann::json value;
    std::string label;
};

class ISourceChoiceProvider {
public:
    virtual ~ISourceChoiceProvider() = default;

    virtual std::vector<SourceChoice> Monitors() const = 0;
    virtual std::vector<SourceChoice> Windows() const = 0;
    virtual std::vector<SourceChoice> Cameras() const = 0;
};

}
