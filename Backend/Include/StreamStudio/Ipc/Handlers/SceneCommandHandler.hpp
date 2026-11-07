#pragma once

#include "StreamStudio/Ipc/ICommandHandler.hpp"
#include "StreamStudio/Scenes/ISceneManager.hpp"

namespace StreamStudio {

class SceneCommandHandler final : public ICommandHandler {
public:
    explicit SceneCommandHandler(ISceneManager& scenes);

    std::vector<std::string_view> Commands() const override;
    Result<nlohmann::json> Handle(std::string_view command, const nlohmann::json& payload) override;

private:
    ISceneManager& scenes_;
};

}
