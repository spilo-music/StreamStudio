#pragma once

#include <functional>
#include <thread>

namespace StreamStudio {

class ParentProcessWatcher {
public:
    ParentProcessWatcher(unsigned long parentProcessId, std::function<void()> onParentExit);
    ~ParentProcessWatcher();

    ParentProcessWatcher(const ParentProcessWatcher&) = delete;
    ParentProcessWatcher& operator=(const ParentProcessWatcher&) = delete;

private:
    void Watch(unsigned long parentProcessId);

    std::function<void()> onParentExit_;
    void* stopEvent_{nullptr};
    std::thread thread_;
};

}
