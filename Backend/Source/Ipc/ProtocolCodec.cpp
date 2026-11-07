#include "StreamStudio/Ipc/ProtocolCodec.hpp"

namespace StreamStudio {

Result<ParsedRequest> ProtocolCodec::ParseRequest(std::string_view text) {
    nlohmann::json document = nlohmann::json::parse(text.begin(), text.end(), nullptr, false);
    if (document.is_discarded() || !document.is_object()) {
        return Fail(Protocol::ErrorCode::InvalidMessage, "message is not a JSON object");
    }
    if (document.value("version", 0) != Protocol::ProtocolVersion) {
        return Fail(Protocol::ErrorCode::InvalidMessage, "unsupported protocol version");
    }
    if (document.value("type", std::string()) != "request") {
        return Fail(Protocol::ErrorCode::InvalidMessage, "message type must be request");
    }
    const auto id = document.find("id");
    const auto command = document.find("command");
    if (id == document.end() || !id->is_string() || command == document.end() || !command->is_string()) {
        return Fail(Protocol::ErrorCode::InvalidMessage, "request requires string id and command");
    }
    ParsedRequest request;
    request.id = id->get<std::string>();
    request.command = command->get<std::string>();
    request.payload = document.value("payload", nlohmann::json::object());
    return request;
}

std::string ProtocolCodec::SerializeSuccess(const std::string& id, const nlohmann::json& payload) {
    return nlohmann::json{{"version", Protocol::ProtocolVersion},
                          {"id", id},
                          {"type", "response"},
                          {"ok", true},
                          {"payload", payload}}
        .dump(-1, ' ', false, nlohmann::json::error_handler_t::replace);
}

std::string ProtocolCodec::SerializeFailure(const std::string& id, const Error& error) {
    return nlohmann::json{{"version", Protocol::ProtocolVersion},
                          {"id", id},
                          {"type", "response"},
                          {"ok", false},
                          {"error", {{"code", error.code}, {"message", error.message}}}}
        .dump(-1, ' ', false, nlohmann::json::error_handler_t::replace);
}

std::string ProtocolCodec::SerializeEvent(std::string_view name, const nlohmann::json& payload) {
    return nlohmann::json{{"version", Protocol::ProtocolVersion},
                          {"type", "event"},
                          {"event", std::string(name)},
                          {"payload", payload}}
        .dump(-1, ' ', false, nlohmann::json::error_handler_t::replace);
}

}
