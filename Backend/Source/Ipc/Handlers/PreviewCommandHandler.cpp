#include "StreamStudio/Ipc/Handlers/PreviewCommandHandler.hpp"

#include "StreamStudio/Ipc/ProtocolCodec.hpp"

namespace StreamStudio {

PreviewCommandHandler::PreviewCommandHandler(IPreviewService& preview) : preview_(preview) {}

std::vector<std::string_view> PreviewCommandHandler::Commands() const {
    return {Protocol::CommandNames::PreviewGetInfo, Protocol::CommandNames::PreviewStart,
            Protocol::CommandNames::PreviewStop};
}

Result<nlohmann::json> PreviewCommandHandler::Handle(std::string_view command, const nlohmann::json& payload) {
    if (command == Protocol::CommandNames::PreviewGetInfo) {
        return nlohmann::json(Protocol::PreviewGetInfoResponse{preview_.Mode(), preview_.IsActive()});
    }
    if (command == Protocol::CommandNames::PreviewStop) {
        preview_.Stop();
        return Empty();
    }
    const auto request = ProtocolCodec::ParsePayload<Protocol::PreviewStartRequest>(payload);
    if (!request) {
        return std::unexpected(request.error());
    }
    const auto size = preview_.Start(static_cast<int>(request->width), static_cast<int>(request->fps));
    if (!size) {
        return std::unexpected(size.error());
    }
    return nlohmann::json(Protocol::PreviewStartResponse{size->width, size->height});
}

}
