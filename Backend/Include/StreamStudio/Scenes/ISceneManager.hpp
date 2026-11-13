#pragma once

#include <string>
#include <vector>

#include "StreamStudio/Core/Error.hpp"

namespace StreamStudio {

class ISceneManager {
public:
    virtual ~ISceneManager() = default;

    virtual Status Create(const std::string& name) = 0;
    virtual Status Remove(const std::string& name) = 0;
    virtual Status Activate(const std::string& name) = 0;
    virtual Status Rename(const std::string& name, const std::string& newName) = 0;
    virtual std::vector<Protocol::SceneInfo> List() const = 0;
    virtual Status SetOrder(const std::vector<std::string>& topFirst) = 0;
    virtual Status SetTransition(const std::string& kind, int durationMs) = 0;
    virtual Protocol::SceneGetTransitionResponse GetTransition() const = 0;
};

}
