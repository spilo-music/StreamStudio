#include "StreamStudio/Core/ConfigurationLoader.hpp"

#include <cstdlib>
#include <fstream>

#include <nlohmann/json.hpp>

namespace StreamStudio {

namespace {

template <typename T>
void ReadOptional(const nlohmann::json& source, const char* key, T& target) {
    if (source.contains(key)) {
        source.at(key).get_to(target);
    }
}

std::chrono::milliseconds ReadMilliseconds(const nlohmann::json& source, const char* key,
                                           std::chrono::milliseconds fallback) {
    if (!source.contains(key)) {
        return fallback;
    }
    return std::chrono::milliseconds(source.at(key).get<int>());
}

}

Result<Configuration> ConfigurationLoader::Load(const CommandLine& commandLine) const {
    Configuration configuration;
    if (const auto path = commandLine.Get("config")) {
        if (auto status = ApplyFile(*path, configuration); !status) {
            return std::unexpected(status.error());
        }
    }
    if (auto status = ApplyCommandLine(commandLine, configuration); !status) {
        return std::unexpected(status.error());
    }
    if (configuration.framePort == 0) {
        configuration.framePort = configuration.port + 1;
    }
    if (auto status = Validate(configuration); !status) {
        return std::unexpected(status.error());
    }
    return configuration;
}

Status ConfigurationLoader::ApplyFile(const std::filesystem::path& path, Configuration& configuration) const {
    std::ifstream stream(path);
    if (!stream) {
        return Fail(Protocol::ErrorCode::NotFound, "configuration file not readable: " + path.string());
    }
    try {
        const nlohmann::json document = nlohmann::json::parse(stream);
        ReadOptional(document, "port", configuration.port);
        ReadOptional(document, "framePort", configuration.framePort);
        ReadOptional(document, "authToken", configuration.authToken);
        if (document.contains("dataDirectory")) {
            configuration.dataDirectory = document.at("dataDirectory").get<std::string>();
        }
        if (document.contains("logDirectory")) {
            configuration.logDirectory = document.at("logDirectory").get<std::string>();
        }
        configuration.statsInterval = ReadMilliseconds(document, "statsIntervalMs", configuration.statsInterval);
        if (document.contains("reconnect")) {
            const auto& reconnect = document.at("reconnect");
            ReadOptional(reconnect, "maxAttempts", configuration.reconnect.maxAttempts);
            configuration.reconnect.initialDelay =
                ReadMilliseconds(reconnect, "initialDelayMs", configuration.reconnect.initialDelay);
            configuration.reconnect.maxDelay =
                ReadMilliseconds(reconnect, "maxDelayMs", configuration.reconnect.maxDelay);
        }
        if (document.contains("obs")) {
            const auto& obs = document.at("obs");
            ReadOptional(obs, "width", configuration.obs.width);
            ReadOptional(obs, "height", configuration.obs.height);
            ReadOptional(obs, "framesPerSecond", configuration.obs.framesPerSecond);
            ReadOptional(obs, "sampleRate", configuration.obs.sampleRate);
            ReadOptional(obs, "useSimulatedGateway", configuration.obs.useSimulatedGateway);
            if (obs.contains("modulePath")) {
                configuration.obs.modulePath = obs.at("modulePath").get<std::string>();
            }
            if (obs.contains("dataPath")) {
                configuration.obs.dataPath = obs.at("dataPath").get<std::string>();
            }
        }
    } catch (const nlohmann::json::exception& exception) {
        return Fail(Protocol::ErrorCode::InvalidPayload,
                    std::string("configuration file invalid: ") + exception.what());
    }
    return {};
}

Status ConfigurationLoader::ApplyCommandLine(const CommandLine& commandLine,
                                             Configuration& configuration) const {
    try {
        if (const auto value = commandLine.Get("port")) {
            configuration.port = std::stoi(*value);
        }
        if (const auto value = commandLine.Get("frame-port")) {
            configuration.framePort = std::stoi(*value);
        }
        if (const auto value = commandLine.Get("parent-pid")) {
            configuration.parentProcessId = std::stoul(*value);
        }
    } catch (const std::exception&) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "numeric command line argument invalid");
    }
    if (const auto value = commandLine.Get("token")) {
        configuration.authToken = *value;
    } else if (const char* fromEnvironment = std::getenv("STREAMSTUDIO_TOKEN");
               fromEnvironment != nullptr && *fromEnvironment != '\0') {
        configuration.authToken = fromEnvironment;
    }
    if (const auto value = commandLine.Get("log-dir")) {
        configuration.logDirectory = *value;
    }
    if (const auto value = commandLine.Get("data-dir")) {
        configuration.dataDirectory = *value;
    }
    if (commandLine.Has("simulate-obs")) {
        configuration.obs.useSimulatedGateway = true;
    }
    return {};
}

Status ConfigurationLoader::Validate(const Configuration& configuration) const {
    if (configuration.port < 1 || configuration.port > 65535) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "port must be between 1 and 65535");
    }
    if (configuration.framePort < 1 || configuration.framePort > 65535 || configuration.framePort == configuration.port) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "frame port must be a different port between 1 and 65535");
    }
    if (configuration.authToken.empty()) {
        return Fail(Protocol::ErrorCode::Unauthorized, "an auth token is required");
    }
    if (configuration.statsInterval.count() < 100) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "stats interval must be at least 100 ms");
    }
    if (configuration.obs.width == 0 || configuration.obs.height == 0 ||
        configuration.obs.framesPerSecond == 0) {
        return Fail(Protocol::ErrorCode::InvalidPayload, "video settings must be positive");
    }
    return {};
}

}
