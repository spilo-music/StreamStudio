#pragma once

#include <optional>
#include <string>
#include <string_view>
#include <unordered_map>

namespace StreamStudio {

class CommandLine {
public:
    CommandLine(int argumentCount, const char* const* arguments);

    std::optional<std::string> Get(std::string_view name) const;
    bool Has(std::string_view name) const;

private:
    std::unordered_map<std::string, std::string> values_;
};

}
