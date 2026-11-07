#pragma once

#include <string>

namespace StreamStudio {

class IEventBroadcaster {
public:
    virtual ~IEventBroadcaster() = default;
    virtual void Broadcast(const std::string& message) = 0;
};

}
