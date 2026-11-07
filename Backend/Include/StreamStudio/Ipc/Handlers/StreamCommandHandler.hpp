#pragma once

#include "StreamStudio/Ipc/ICommandHandler.hpp"
#include "StreamStudio/Streaming/IStreamOutputManager.hpp"

namespace StreamStudio {

class StreamCommandHandler final : public ICommandHandler {
public:
    explicit StreamCommandHandler(IStreamOutputManager& stream);

    std::vector<std::string_view> Commands() const override;
    Result<nlohmann::json> Handle(std::string_view command, const nlohmann::json& payload) override;

private:
    IStreamOutputManager& stream_;
};

}
