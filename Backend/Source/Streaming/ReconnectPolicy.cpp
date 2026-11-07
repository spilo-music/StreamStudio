#include "StreamStudio/Streaming/ReconnectPolicy.hpp"

#include <algorithm>

namespace StreamStudio {

ReconnectPolicy::ReconnectPolicy(ReconnectSettings settings) : settings_(settings) {}

std::optional<std::chrono::milliseconds> ReconnectPolicy::DelayForAttempt(int attempt) const {
    if (attempt < 1 || attempt > settings_.maxAttempts) {
        return std::nullopt;
    }
    std::chrono::milliseconds delay = settings_.initialDelay;
    for (int step = 1; step < attempt && delay < settings_.maxDelay; ++step) {
        delay *= 2;
    }
    return std::min(delay, settings_.maxDelay);
}

}
