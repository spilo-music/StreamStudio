#pragma once

#include <string>

namespace StreamStudio {

class IBinaryBroadcaster {
public:
    virtual ~IBinaryBroadcaster() = default;
    virtual void BroadcastBinary(const std::string& message) = 0;
};

}
