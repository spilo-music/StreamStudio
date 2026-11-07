#include "StreamStudio/Ipc/Handlers/RecordingCommandHandler.hpp"

#include "StreamStudio/Ipc/ProtocolCodec.hpp"

namespace StreamStudio {

RecordingCommandHandler::RecordingCommandHandler(IRecordingManager& recording) : recording_(recording) {}

std::vector<std::string_view> RecordingCommandHandler::Commands() const {
    return {Protocol::CommandNames::RecordingStart, Protocol::CommandNames::RecordingStop};
}

Result<nlohmann::json> RecordingCommandHandler::Handle(std::string_view command,
                                                       const nlohmann::json& payload) {
    if (command == Protocol::CommandNames::RecordingStop) {
        return FromStatus(recording_.Stop());
    }
    const auto request = ProtocolCodec::ParsePayload<Protocol::RecordingStartRequest>(payload);
    if (!request) {
        return std::unexpected(request.error());
    }
    const std::u8string utf8Path(request->path.begin(), request->path.end());
    return FromStatus(recording_.Start(std::filesystem::path(utf8Path)));
}

}
