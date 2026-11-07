#pragma once

#include <string_view>

namespace StreamStudio {

class ILogSink {
public:
    virtual ~ILogSink() = default;
    virtual void Write(std::string_view line) = 0;
};

}
