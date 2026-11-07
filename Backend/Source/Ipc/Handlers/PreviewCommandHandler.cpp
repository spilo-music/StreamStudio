#include "StreamStudio/Ipc/Handlers/PreviewCommandHandler.hpp"

#include "StreamStudio/Ipc/ProtocolCodec.hpp"

namespace StreamStudio {

PreviewCommandHandler::PreviewCommandHandler(IPreviewService& preview) : preview_(preview) {}

std::vector<std::string_view> PreviewCommandHandler::Commands() const {
    return {Protocol::CommandNames::PreviewGetInfo, Protocol::CommandNames::PreviewStart,
            Protocol::CommandNames::PreviewStop, Protocol::CommandNames::PreviewStartShared,
            Protocol::CommandNames::PreviewStopShared};
}

Result<nlohmann::json> PreviewCommandHandler::Handle(std::string_view command, const nlohmann::json& payload) {
    if (command == Protocol::CommandNames::PreviewGetInfo) {
        return nlohmann::json(Protocol::PreviewGetInfoResponse{preview_.Mode(), preview_.IsActive()});
    }
    if (command == Protocol::CommandNames::PreviewStop) {
        preview_.Stop();
        return Empty();
    }
    if (command == Protocol::CommandNames::PreviewStopShared) {
        preview_.StopShared();
        return Empty();
    }
    if (command == Protocol::CommandNames::PreviewStartShared) {
        auto started = preview_.StartShared();
        if (!started) {
            return std::unexpected(started.error());
        }
        return nlohmann::json(*started);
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
