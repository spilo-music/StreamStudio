#pragma once

#include <string_view>
#include <vector>

#include <nlohmann/json.hpp>

#include "StreamStudio/Core/Error.hpp"

namespace StreamStudio {

class ICommandHandler {
public:
    virtual ~ICommandHandler() = default;

    virtual std::vector<std::string_view> Commands() const = 0;
    virtual Result<nlohmann::json> Handle(std::string_view command, const nlohmann::json& payload) = 0;

protected:
    static Result<nlohmann::json> Empty() {
        return nlohmann::json::object();
    }

    static Result<nlohmann::json> FromStatus(const Status& status) {
        if (!status) {
            return std::unexpected(status.error());
        }
        return nlohmann::json::object();
    }
};

}
