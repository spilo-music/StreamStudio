#include <cstdio>
#include <cstdlib>
#include <exception>


#include "StreamStudio/Application/Application.hpp"
#include "StreamStudio/Core/ConfigurationLoader.hpp"
#include "StreamStudio/Utilities/CommandLine.hpp"

#include <windows.h>

int main(int argumentCount, char** arguments) {
    SetPriorityClass(GetCurrentProcess(), ABOVE_NORMAL_PRIORITY_CLASS);
    std::set_terminate([] {
        try {
            const auto current = std::current_exception();
            if (current != nullptr) {
                std::rethrow_exception(current);
            }
        } catch (const std::exception& exception) {
            std::fprintf(stderr, "fatal: unhandled exception: %s\n", exception.what());
        } catch (...) {
            std::fprintf(stderr, "fatal: unhandled exception of unknown type\n");
        }
        std::fflush(stderr);
        std::abort();
    });
    const StreamStudio::CommandLine commandLine(argumentCount, arguments);
    auto configuration = StreamStudio::ConfigurationLoader().Load(commandLine);
    if (!configuration) {
        std::fprintf(stderr, "configuration error: %s\n", configuration.error().message.c_str());
        return 2;
    }
    StreamStudio::Application application(std::move(*configuration));
    return application.Run();
}
