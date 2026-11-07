#pragma once

#include "StreamStudio/Audio/IAudioMixerService.hpp"
#include "StreamStudio/Ipc/ICommandHandler.hpp"

namespace StreamStudio {

class AudioCommandHandler final : public ICommandHandler {
public:
    explicit AudioCommandHandler(IAudioMixerService& mixer);

    std::vector<std::string_view> Commands() const override;
    Result<nlohmann::json> Handle(std::string_view command, const nlohmann::json& payload) override;

private:
    IAudioMixerService& mixer_;
};

}
