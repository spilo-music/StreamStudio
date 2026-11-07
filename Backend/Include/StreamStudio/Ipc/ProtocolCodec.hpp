#pragma once

#include <string>
#include <string_view>

#include <nlohmann/json.hpp>

#include "StreamStudio/Core/Error.hpp"

namespace StreamStudio {

struct ParsedRequest {
    std::string id;
    std::string command;
    nlohmann::json payload;
};

class ProtocolCodec {
public:
    static Result<ParsedRequest> ParseRequest(std::string_view text);
    static std::string SerializeSuccess(const std::string& id, const nlohmann::json& payload);
    static std::string SerializeFailure(const std::string& id, const Error& error);
    static std::string SerializeEvent(std::string_view name, const nlohmann::json& payload);

    template <typename T>
    static Result<T> ParsePayload(const nlohmann::json& payload) {
        try {
            return payload.get<T>();
        } catch (const std::exception& exception) {
            return Fail(Protocol::ErrorCode::InvalidPayload, exception.what());
        }
    }
};

}
