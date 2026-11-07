#pragma once

#include "StreamStudio/Ipc/ICommandHandler.hpp"
#include "StreamStudio/Preview/IPreviewService.hpp"

namespace StreamStudio {

class PreviewCommandHandler final : public ICommandHandler {
public:
    explicit PreviewCommandHandler(IPreviewService& preview);

    std::vector<std::string_view> Commands() const override;
    Result<nlohmann::json> Handle(std::string_view command, const nlohmann::json& payload) override;

private:
    IPreviewService& preview_;
};

}
