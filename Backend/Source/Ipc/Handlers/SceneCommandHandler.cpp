#include "StreamStudio/Ipc/Handlers/SceneCommandHandler.hpp"

#include "StreamStudio/Ipc/ProtocolCodec.hpp"

namespace StreamStudio {

SceneCommandHandler::SceneCommandHandler(ISceneManager& scenes) : scenes_(scenes) {}

std::vector<std::string_view> SceneCommandHandler::Commands() const {
    return {Protocol::CommandNames::SceneList,          Protocol::CommandNames::SceneCreate,
            Protocol::CommandNames::SceneRemove,        Protocol::CommandNames::SceneActivate,
            Protocol::CommandNames::SceneRename,        Protocol::CommandNames::SceneSetOrder,
            Protocol::CommandNames::SceneGetTransition, Protocol::CommandNames::SceneSetTransition};
}

Result<nlohmann::json> SceneCommandHandler::Handle(std::string_view command, const nlohmann::json& payload) {
    if (command == Protocol::CommandNames::SceneList) {
        return nlohmann::json(Protocol::SceneListResponse{scenes_.List()});
    }
    if (command == Protocol::CommandNames::SceneCreate) {
        const auto request = ProtocolCodec::ParsePayload<Protocol::SceneCreateRequest>(payload);
        return request ? FromStatus(scenes_.Create(request->name)) : std::unexpected(request.error());
    }
    if (command == Protocol::CommandNames::SceneRemove) {
        const auto request = ProtocolCodec::ParsePayload<Protocol::SceneRemoveRequest>(payload);
        return request ? FromStatus(scenes_.Remove(request->name)) : std::unexpected(request.error());
    }
    if (command == Protocol::CommandNames::SceneRename) {
        const auto request = ProtocolCodec::ParsePayload<Protocol::SceneRenameRequest>(payload);
        return request ? FromStatus(scenes_.Rename(request->name, request->newName))
                       : std::unexpected(request.error());
    }
    if (command == Protocol::CommandNames::SceneSetOrder) {
        const auto request = ProtocolCodec::ParsePayload<Protocol::SceneSetOrderRequest>(payload);
        return request ? FromStatus(scenes_.SetOrder(request->names)) : std::unexpected(request.error());
    }
    if (command == Protocol::CommandNames::SceneGetTransition) {
        return nlohmann::json(scenes_.GetTransition());
    }
    if (command == Protocol::CommandNames::SceneSetTransition) {
        const auto request = ProtocolCodec::ParsePayload<Protocol::SceneSetTransitionRequest>(payload);
        return request ? FromStatus(scenes_.SetTransition(request->kind, request->durationMs))
                       : std::unexpected(request.error());
    }
    const auto request = ProtocolCodec::ParsePayload<Protocol::SceneActivateRequest>(payload);
    return request ? FromStatus(scenes_.Activate(request->name)) : std::unexpected(request.error());
}

}
