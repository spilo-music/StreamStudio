#include "StreamStudio/Ipc/Handlers/StreamCommandHandler.hpp"

#include "StreamStudio/Ipc/ProtocolCodec.hpp"

namespace StreamStudio {

StreamCommandHandler::StreamCommandHandler(IStreamOutputManager& stream) : stream_(stream) {}

std::vector<std::string_view> StreamCommandHandler::Commands() const {
    return {Protocol::CommandNames::StreamStart, Protocol::CommandNames::StreamStop};
}

Result<nlohmann::json> StreamCommandHandler::Handle(std::string_view command, const nlohmann::json& payload) {
    if (command == Protocol::CommandNames::StreamStop) {
        return FromStatus(stream_.Stop());
    }
    const auto request = ProtocolCodec::ParsePayload<Protocol::StreamStartRequest>(payload);
    if (!request) {
        return std::unexpected(request.error());
    }
    StreamTarget target;
    target.protocol = request->protocol;
    target.url = request->url;
    target.key = request->key;
    target.bitrateKbps = static_cast<int>(request->bitrateKbps);
    return FromStatus(stream_.Start(target));
}

}
