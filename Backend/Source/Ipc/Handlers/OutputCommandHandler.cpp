#include "StreamStudio/Ipc/Handlers/OutputCommandHandler.hpp"

#include "StreamStudio/Ipc/ProtocolCodec.hpp"

namespace StreamStudio {

OutputCommandHandler::OutputCommandHandler(OutputSettingsService& settings) : settings_(settings) {}

std::vector<std::string_view> OutputCommandHandler::Commands() const {
    return {Protocol::CommandNames::OutputConfigure, Protocol::CommandNames::VideoConfigure};
}

Result<nlohmann::json> OutputCommandHandler::Handle(std::string_view command, const nlohmann::json& payload) {
    if (command == Protocol::CommandNames::OutputConfigure) {
        const auto request = ProtocolCodec::ParsePayload<Protocol::OutputConfigureRequest>(payload);
        if (!request) {
            return std::unexpected(request.error());
        }
        return FromStatus(settings_.ConfigureOutput(*request));
    }
    const auto request = ProtocolCodec::ParsePayload<Protocol::VideoConfigureRequest>(payload);
    if (!request) {
        return std::unexpected(request.error());
    }
    auto applied = settings_.ConfigureVideo(*request);
    if (!applied) {
        return std::unexpected(applied.error());
    }
    return nlohmann::json(*applied);
}

}
