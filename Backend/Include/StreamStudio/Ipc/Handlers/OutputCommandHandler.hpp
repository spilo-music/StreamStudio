#pragma once

#include "StreamStudio/Ipc/ICommandHandler.hpp"
#include "StreamStudio/Streaming/OutputSettingsService.hpp"

namespace StreamStudio {

class OutputCommandHandler final : public ICommandHandler {
public:
    explicit OutputCommandHandler(OutputSettingsService& settings);

    std::vector<std::string_view> Commands() const override;
    Result<nlohmann::json> Handle(std::string_view command, const nlohmann::json& payload) override;

private:
    OutputSettingsService& settings_;
};

}
