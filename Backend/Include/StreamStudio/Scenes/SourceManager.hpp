#pragma once

#include "StreamStudio/Obs/IObsGateway.hpp"
#include "StreamStudio/Scenes/ISourceManager.hpp"
#include "StreamStudio/Sources/ISourcePropertyService.hpp"

namespace StreamStudio {

class SourceManager final : public ISourceManager {
public:
    SourceManager(IObsGateway& gateway, const ISourcePropertyService& properties);

    Status Add(const std::string& sceneName, const std::string& sourceName,
               const std::string& kind) override;
    Status Remove(const std::string& sceneName, const std::string& sourceName) override;
    Status Rename(const std::string& sceneName, const std::string& sourceName,
                  const std::string& newName) override;
    Result<std::vector<Protocol::SourceInfo>> List(const std::string& sceneName) const override;
    Status SetFlags(const std::string& sceneName, const std::string& sourceName, bool visible,
                    bool locked) override;
    Status SetOrder(const std::string& sceneName, const std::vector<std::string>& topFirst) override;
    Result<Protocol::SourceGetLayoutResponse> Layout(const std::string& sceneName) const override;
    Status SetGeometry(const std::string& sceneName, const std::string& sourceName, double x, double y,
                       double width, double height) override;

private:
    IObsGateway& gateway_;
    const ISourcePropertyService& properties_;
};

}
