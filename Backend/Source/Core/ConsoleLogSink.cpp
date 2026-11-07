#include "StreamStudio/Core/ConsoleLogSink.hpp"

#include <cstdio>

namespace StreamStudio {

void ConsoleLogSink::Write(std::string_view line) {
    std::fwrite(line.data(), 1, line.size(), stderr);
    std::fputc('\n', stderr);
    std::fflush(stderr);
}

}
