#pragma once

#include "StreamStudio/Core/ShutdownSignal.hpp"

namespace StreamStudio {

class ConsoleInterruptHandler {
public:
    explicit ConsoleInterruptHandler(ShutdownSignal& signal);
    ~ConsoleInterruptHandler();

    ConsoleInterruptHandler(const ConsoleInterruptHandler&) = delete;
    ConsoleInterruptHandler& operator=(const ConsoleInterruptHandler&) = delete;
};

}
