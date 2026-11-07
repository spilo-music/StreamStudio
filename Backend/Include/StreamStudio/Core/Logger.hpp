#pragma once

#include <memory>
#include <mutex>
#include <string_view>
#include <vector>

#include "StreamStudio/Core/ILogSink.hpp"
#include "StreamStudio/Core/LogLevel.hpp"

namespace StreamStudio {

class Logger {
public:
    explicit Logger(LogLevel minimumLevel);

    void AddSink(std::unique_ptr<ILogSink> sink);
    void Log(LogLevel level, std::string_view component, std::string_view message);

    void Debug(std::string_view component, std::string_view message);
    void Info(std::string_view component, std::string_view message);
    void Warning(std::string_view component, std::string_view message);
    void Error(std::string_view component, std::string_view message);

private:
    LogLevel minimumLevel_;
    std::mutex mutex_;
    std::vector<std::unique_ptr<ILogSink>> sinks_;
};

}
