#include "StreamStudio/Core/Logger.hpp"

#include <chrono>
#include <format>

namespace StreamStudio {

Logger::Logger(LogLevel minimumLevel) : minimumLevel_(minimumLevel) {}

void Logger::AddSink(std::unique_ptr<ILogSink> sink) {
    std::lock_guard lock(mutex_);
    sinks_.push_back(std::move(sink));
}

void Logger::Log(LogLevel level, std::string_view component, std::string_view message) {
    if (level < minimumLevel_) {
        return;
    }
    const auto now = std::chrono::floor<std::chrono::milliseconds>(std::chrono::system_clock::now());
    const std::string line =
        std::format("{:%Y-%m-%d %H:%M:%S} [{}] [{}] {}", now, ToString(level), component, message);
    std::lock_guard lock(mutex_);
    for (const auto& sink : sinks_) {
        sink->Write(line);
    }
}

void Logger::Debug(std::string_view component, std::string_view message) {
    Log(LogLevel::Debug, component, message);
}

void Logger::Info(std::string_view component, std::string_view message) {
    Log(LogLevel::Info, component, message);
}

void Logger::Warning(std::string_view component, std::string_view message) {
    Log(LogLevel::Warning, component, message);
}

void Logger::Error(std::string_view component, std::string_view message) {
    Log(LogLevel::Error, component, message);
}

}
