#pragma once

#include "StreamStudio/Core/Configuration.hpp"
#include "StreamStudio/Core/Logger.hpp"
#include "StreamStudio/Core/ShutdownSignal.hpp"

namespace StreamStudio {

class Application {
public:
    explicit Application(Configuration configuration);

    int Run();
    void RequestShutdown();

private:
    Configuration configuration_;
    Logger logger_;
    ShutdownSignal shutdownSignal_;
};

}
