#include "StreamStudio/Utilities/CommandLine.hpp"

namespace StreamStudio {

CommandLine::CommandLine(int argumentCount, const char* const* arguments) {
    for (int index = 1; index < argumentCount; ++index) {
        std::string_view argument = arguments[index];
        if (!argument.starts_with("--")) {
            continue;
        }
        argument.remove_prefix(2);
        const auto equals = argument.find('=');
        if (equals != std::string_view::npos) {
            values_[std::string(argument.substr(0, equals))] = std::string(argument.substr(equals + 1));
            continue;
        }
        const bool hasValue =
            index + 1 < argumentCount && !std::string_view(arguments[index + 1]).starts_with("--");
        if (hasValue) {
            values_[std::string(argument)] = arguments[++index];
        } else {
            values_[std::string(argument)] = "true";
        }
    }
}

std::optional<std::string> CommandLine::Get(std::string_view name) const {
    const auto found = values_.find(std::string(name));
    if (found == values_.end()) {
        return std::nullopt;
    }
    return found->second;
}

bool CommandLine::Has(std::string_view name) const {
    return values_.contains(std::string(name));
}

}
