#pragma once

#include <string_view>

namespace StreamStudio {

enum class LogLevel { Debug, Info, Warning, Error };

constexpr std::string_view ToString(LogLevel level) {
    switch (level) {
        case LogLevel::Debug:
            return "DEBUG";
        case LogLevel::Info:
            return "INFO";
        case LogLevel::Warning:
            return "WARN";
        case LogLevel::Error:
            return "ERROR";
    }
    return "";
}

}
