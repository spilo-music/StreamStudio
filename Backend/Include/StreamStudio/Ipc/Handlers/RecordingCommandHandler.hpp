#pragma once

#include "StreamStudio/Ipc/ICommandHandler.hpp"
#include "StreamStudio/Streaming/IRecordingManager.hpp"

namespace StreamStudio {

class RecordingCommandHandler final : public ICommandHandler {
public:
    explicit RecordingCommandHandler(IRecordingManager& recording);

    std::vector<std::string_view> Commands() const override;
    Result<nlohmann::json> Handle(std::string_view command, const nlohmann::json& payload) override;

private:
    IRecordingManager& recording_;
};

}
