#pragma once

#include <functional>

#include "StreamStudio/Ipc/ICommandHandler.hpp"

namespace StreamStudio {

class SystemCommandHandler final : public ICommandHandler {
public:
    SystemCommandHandler(bool obsAvailable, std::function<void()> onShutdownRequested);

    std::vector<std::string_view> Commands() const override;
    Result<nlohmann::json> Handle(std::string_view command, const nlohmann::json& payload) override;

private:
    bool obsAvailable_;
    std::function<void()> onShutdownRequested_;
};

}
