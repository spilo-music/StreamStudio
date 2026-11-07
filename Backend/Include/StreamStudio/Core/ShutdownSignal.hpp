#pragma once

#include <condition_variable>
#include <mutex>

namespace StreamStudio {

class ShutdownSignal {
public:
    void Request();
    void Wait();
    bool IsRequested();

private:
    std::mutex mutex_;
    std::condition_variable condition_;
    bool requested_{false};
};

}
