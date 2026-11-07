#include "StreamStudio/Core/ParentProcessWatcher.hpp"

#include <windows.h>

namespace StreamStudio {

ParentProcessWatcher::ParentProcessWatcher(unsigned long parentProcessId, std::function<void()> onParentExit)
    : onParentExit_(std::move(onParentExit)) {
    if (parentProcessId == 0) {
        return;
    }
    stopEvent_ = CreateEventW(nullptr, TRUE, FALSE, nullptr);
    thread_ = std::thread([this, parentProcessId] { Watch(parentProcessId); });
}

ParentProcessWatcher::~ParentProcessWatcher() {
    if (stopEvent_ != nullptr) {
        SetEvent(stopEvent_);
    }
    if (thread_.joinable()) {
        thread_.join();
    }
    if (stopEvent_ != nullptr) {
        CloseHandle(stopEvent_);
    }
}

void ParentProcessWatcher::Watch(unsigned long parentProcessId) {
    HANDLE parent = OpenProcess(SYNCHRONIZE, FALSE, parentProcessId);
    if (parent == nullptr) {
        onParentExit_();
        return;
    }
    HANDLE handles[2] = {parent, stopEvent_};
    const DWORD result = WaitForMultipleObjects(2, handles, FALSE, INFINITE);
    CloseHandle(parent);
    if (result == WAIT_OBJECT_0) {
        onParentExit_();
    }
}

}
