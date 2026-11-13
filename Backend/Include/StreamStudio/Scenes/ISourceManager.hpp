#pragma once

#include <string>
#include <vector>

#include "StreamStudio/Core/Error.hpp"

namespace StreamStudio {

class ISourceManager {
public:
    virtual ~ISourceManager() = default;

    virtual Status Add(const std::string& sceneName, const std::string& sourceName,
                       const std::string& kind) = 0;
    virtual Status Remove(const std::string& sceneName, const std::string& sourceName) = 0;
    virtual Status Rename(const std::string& sceneName, const std::string& sourceName,
                          const std::string& newName) = 0;
    virtual Result<std::vector<Protocol::SourceInfo>> List(const std::string& sceneName) const = 0;
    virtual Status SetFlags(const std::string& sceneName, const std::string& sourceName, bool visible,
                            bool locked) = 0;
    virtual Status SetOrder(const std::string& sceneName, const std::vector<std::string>& topFirst) = 0;
    virtual Result<Protocol::SourceGetLayoutResponse> Layout(const std::string& sceneName) const = 0;
    virtual Status SetGeometry(const std::string& sceneName, const std::string& sourceName, double x, double y,
                               double width, double height) = 0;
};

}
