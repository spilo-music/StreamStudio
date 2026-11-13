#include "StreamStudio/Ipc/Handlers/SourceCommandHandler.hpp"

#include "StreamStudio/Ipc/ProtocolCodec.hpp"

namespace StreamStudio {

SourceCommandHandler::SourceCommandHandler(ISourceManager& sources, ISourcePropertyService& properties)
    : sources_(sources), properties_(properties) {}

std::vector<std::string_view> SourceCommandHandler::Commands() const {
    return {Protocol::CommandNames::SourceAdd,           Protocol::CommandNames::SourceRemove,
            Protocol::CommandNames::SourceRename,        Protocol::CommandNames::SourceList,
            Protocol::CommandNames::SourceGetProperties, Protocol::CommandNames::SourceSetProperties,
            Protocol::CommandNames::SourceSetFlags,      Protocol::CommandNames::SourceGetLayout,
            Protocol::CommandNames::SourceSetGeometry,   Protocol::CommandNames::SourceSetOrder};
}

Result<nlohmann::json> SourceCommandHandler::Handle(std::string_view command, const nlohmann::json& payload) {
    if (command == Protocol::CommandNames::SourceAdd) {
        const auto request = ProtocolCodec::ParsePayload<Protocol::SourceAddRequest>(payload);
        if (!request) {
            return std::unexpected(request.error());
        }
        return FromStatus(sources_.Add(request->sceneName, request->sourceName, request->kind));
    }
    if (command == Protocol::CommandNames::SourceList) {
        const auto request = ProtocolCodec::ParsePayload<Protocol::SourceListRequest>(payload);
        if (!request) {
            return std::unexpected(request.error());
        }
        auto listed = sources_.List(request->sceneName);
        if (!listed) {
            return std::unexpected(listed.error());
        }
        return nlohmann::json(Protocol::SourceListResponse{std::move(*listed)});
    }
    if (command == Protocol::CommandNames::SourceGetProperties) {
        const auto request = ProtocolCodec::ParsePayload<Protocol::SourceGetPropertiesRequest>(payload);
        if (!request) {
            return std::unexpected(request.error());
        }
        auto described = properties_.Describe(request->sceneName, request->sourceName);
        if (!described) {
            return std::unexpected(described.error());
        }
        return nlohmann::json(*described);
    }
    if (command == Protocol::CommandNames::SourceSetProperties) {
        const auto request = ProtocolCodec::ParsePayload<Protocol::SourceSetPropertiesRequest>(payload);
        if (!request) {
            return std::unexpected(request.error());
        }
        auto applied = properties_.Apply(request->sceneName, request->sourceName, request->values);
        if (!applied) {
            return std::unexpected(applied.error());
        }
        return nlohmann::json(*applied);
    }
    if (command == Protocol::CommandNames::SourceGetLayout) {
        const auto request = ProtocolCodec::ParsePayload<Protocol::SourceGetLayoutRequest>(payload);
        if (!request) {
            return std::unexpected(request.error());
        }
        auto layout = sources_.Layout(request->sceneName);
        if (!layout) {
            return std::unexpected(layout.error());
        }
        return nlohmann::json(*layout);
    }
    if (command == Protocol::CommandNames::SourceSetOrder) {
        const auto request = ProtocolCodec::ParsePayload<Protocol::SourceSetOrderRequest>(payload);
        if (!request) {
            return std::unexpected(request.error());
        }
        return FromStatus(sources_.SetOrder(request->sceneName, request->sourceNames));
    }
    if (command == Protocol::CommandNames::SourceSetGeometry) {
        const auto request = ProtocolCodec::ParsePayload<Protocol::SourceSetGeometryRequest>(payload);
        if (!request) {
            return std::unexpected(request.error());
        }
        return FromStatus(sources_.SetGeometry(request->sceneName, request->sourceName, request->x, request->y,
                                               request->width, request->height));
    }
    if (command == Protocol::CommandNames::SourceRename) {
        const auto request = ProtocolCodec::ParsePayload<Protocol::SourceRenameRequest>(payload);
        if (!request) {
            return std::unexpected(request.error());
        }
        return FromStatus(sources_.Rename(request->sceneName, request->sourceName, request->newName));
    }
    if (command == Protocol::CommandNames::SourceSetFlags) {
        const auto request = ProtocolCodec::ParsePayload<Protocol::SourceSetFlagsRequest>(payload);
        if (!request) {
            return std::unexpected(request.error());
        }
        return FromStatus(
            sources_.SetFlags(request->sceneName, request->sourceName, request->visible, request->locked));
    }
    const auto request = ProtocolCodec::ParsePayload<Protocol::SourceRemoveRequest>(payload);
    if (!request) {
        return std::unexpected(request.error());
    }
    return FromStatus(sources_.Remove(request->sceneName, request->sourceName));
}

}
