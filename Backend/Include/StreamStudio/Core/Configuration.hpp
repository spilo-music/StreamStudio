#pragma once

#include <chrono>
#include <cstdint>
#include <filesystem>
#include <string>

namespace StreamStudio {

struct ReconnectSettings {
    int maxAttempts{10};
    std::chrono::milliseconds initialDelay{1000};
    std::chrono::milliseconds maxDelay{30000};
};

struct ObsSettings {
    std::uint32_t width{1920};
    std::uint32_t height{1080};
    std::uint32_t framesPerSecond{60};
    std::uint32_t sampleRate{48000};
    std::filesystem::path modulePath;
    std::filesystem::path dataPath;
    bool useSimulatedGateway{false};
};

struct Configuration {
    int port{47800};
    int framePort{0};
    std::string authToken;
    unsigned long parentProcessId{0};
    std::filesystem::path logDirectory{"Logs"};
    std::filesystem::path dataDirectory;
    std::chrono::milliseconds statsInterval{1000};
    ReconnectSettings reconnect;
    ObsSettings obs;
};

}
