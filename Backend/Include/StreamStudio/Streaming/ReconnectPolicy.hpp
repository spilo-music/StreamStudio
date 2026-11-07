#pragma once

#include <chrono>
#include <optional>

#include "StreamStudio/Core/Configuration.hpp"

namespace StreamStudio {

class ReconnectPolicy {
public:
    explicit ReconnectPolicy(ReconnectSettings settings);

    std::optional<std::chrono::milliseconds> DelayForAttempt(int attempt) const;

private:
    ReconnectSettings settings_;
};

}
