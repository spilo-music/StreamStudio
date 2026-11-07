#include "StreamStudio/Core/ShutdownSignal.hpp"

namespace StreamStudio {

void ShutdownSignal::Request() {
    {
        std::lock_guard lock(mutex_);
        requested_ = true;
    }
    condition_.notify_all();
}

void ShutdownSignal::Wait() {
    std::unique_lock lock(mutex_);
    condition_.wait(lock, [this] { return requested_; });
}

bool ShutdownSignal::IsRequested() {
    std::lock_guard lock(mutex_);
    return requested_;
}

}
