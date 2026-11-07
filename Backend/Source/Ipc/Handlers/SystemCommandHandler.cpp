#include "StreamStudio/Ipc/Handlers/SystemCommandHandler.hpp"

#include <chrono>

namespace StreamStudio {

SystemCommandHandler::SystemCommandHandler(bool obsAvailable, std::function<void()> onShutdownRequested)
    : obsAvailable_(obsAvailable), onShutdownRequested_(std::move(onShutdownRequested)) {}

std::vector<std::string_view> SystemCommandHandler::Commands() const {
    return {Protocol::CommandNames::SystemPing, Protocol::CommandNames::SystemGetInfo,
            Protocol::CommandNames::SystemShutdown};
}

Result<nlohmann::json> SystemCommandHandler::Handle(std::string_view command, const nlohmann::json&) {
    if (command == Protocol::CommandNames::SystemShutdown) {
        if (onShutdownRequested_) {
            onShutdownRequested_();
        }
        return Empty();
    }
    if (command == Protocol::CommandNames::SystemPing) {
        const auto now = std::chrono::duration_cast<std::chrono::milliseconds>(
            std::chrono::system_clock::now().time_since_epoch());
        return nlohmann::json(Protocol::SystemPingResponse{now.count()});
    }
    Protocol::SystemGetInfoResponse info;
    info.backendVersion = STREAMSTUDIO_VERSION;
    info.protocolVersion = Protocol::ProtocolVersion;
    info.obsAvailable = obsAvailable_;
    return nlohmann::json(info);
}

}
