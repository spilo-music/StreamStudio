#pragma once

#include <atomic>
#include <cstdint>
#include <thread>

#include "StreamStudio/Utilities/ISystemStatsSampler.hpp"

namespace StreamStudio {

class WindowsSystemStatsSampler final : public ISystemStatsSampler {
public:
    WindowsSystemStatsSampler();
    ~WindowsSystemStatsSampler() override;

    WindowsSystemStatsSampler(const WindowsSystemStatsSampler&) = delete;
    WindowsSystemStatsSampler& operator=(const WindowsSystemStatsSampler&) = delete;

    double CpuUsagePercent() override;
    double GpuUsagePercent() override;

private:
    std::uint64_t previousIdle_{0};
    std::uint64_t previousTotal_{0};
    void InitializeGpuCounter();

    std::atomic<void*> gpuCounter_{nullptr};
    std::atomic<void*> gpuQuery_{nullptr};
    std::jthread gpuInitializer_;
};

}
