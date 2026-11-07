#pragma once

#include "StreamStudio/Ipc/ICommandHandler.hpp"
#include "StreamStudio/Scenes/ISourceManager.hpp"
#include "StreamStudio/Sources/ISourcePropertyService.hpp"

namespace StreamStudio {

class SourceCommandHandler final : public ICommandHandler {
public:
    SourceCommandHandler(ISourceManager& sources, ISourcePropertyService& properties);

    std::vector<std::string_view> Commands() const override;
    Result<nlohmann::json> Handle(std::string_view command, const nlohmann::json& payload) override;

private:
    ISourceManager& sources_;
    ISourcePropertyService& properties_;
};

}
