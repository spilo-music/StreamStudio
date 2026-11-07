#include "StreamStudio/Core/ConsoleInterruptHandler.hpp"

#include <atomic>

#include <windows.h>

namespace StreamStudio {

namespace {

std::atomic<ShutdownSignal*> activeSignal{nullptr};

BOOL WINAPI HandleControlEvent(DWORD) {
    if (ShutdownSignal* signal = activeSignal.load()) {
        signal->Request();
        return TRUE;
    }
    return FALSE;
}

}

ConsoleInterruptHandler::ConsoleInterruptHandler(ShutdownSignal& signal) {
    activeSignal.store(&signal);
    SetConsoleCtrlHandler(HandleControlEvent, TRUE);
}

ConsoleInterruptHandler::~ConsoleInterruptHandler() {
    SetConsoleCtrlHandler(HandleControlEvent, FALSE);
    activeSignal.store(nullptr);
}

}
