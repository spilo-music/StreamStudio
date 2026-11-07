#pragma once

#include "StreamStudio/Core/ILogSink.hpp"

namespace StreamStudio {

class ConsoleLogSink final : public ILogSink {
public:
    void Write(std::string_view line) override;
};

}
