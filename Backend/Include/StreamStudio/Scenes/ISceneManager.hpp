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
    virtual std::vector<Protocol::SceneInfo> List() const = 0;
};

}
