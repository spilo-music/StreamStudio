#include "StreamStudio/Utilities/WindowsSystemStatsSampler.hpp"

#include <algorithm>
#include <vector>

#include <windows.h>

#include <pdh.h>
#include <pdhmsg.h>

namespace StreamStudio {

namespace {

std::uint64_t ToInteger(const FILETIME& time) {
    return (static_cast<std::uint64_t>(time.dwHighDateTime) << 32) | time.dwLowDateTime;
}

}

WindowsSystemStatsSampler::WindowsSystemStatsSampler() {
    gpuInitializer_ = std::jthread([this] { InitializeGpuCounter(); });
}

void WindowsSystemStatsSampler::InitializeGpuCounter() {
    PDH_HQUERY query = nullptr;
    if (PdhOpenQueryW(nullptr, 0, &query) != ERROR_SUCCESS) {
        return;
    }
    PDH_HCOUNTER counter = nullptr;
    if (PdhAddEnglishCounterW(query, L"\\GPU Engine(*engtype_3D)\\Utilization Percentage", 0, &counter) !=
        ERROR_SUCCESS) {
        PdhCloseQuery(query);
        return;
    }
    PdhCollectQueryData(query);
    gpuCounter_.store(counter, std::memory_order_release);
    gpuQuery_.store(query, std::memory_order_release);
}

WindowsSystemStatsSampler::~WindowsSystemStatsSampler() {
    if (gpuInitializer_.joinable()) {
        gpuInitializer_.join();
    }
    void* query = gpuQuery_.exchange(nullptr);
    if (query != nullptr) {
        PdhCloseQuery(static_cast<PDH_HQUERY>(query));
    }
}

double WindowsSystemStatsSampler::CpuUsagePercent() {
    FILETIME idle{};
    FILETIME kernel{};
    FILETIME user{};
    if (!GetSystemTimes(&idle, &kernel, &user)) {
        return 0.0;
    }
    const std::uint64_t idleTicks = ToInteger(idle);
    const std::uint64_t totalTicks = ToInteger(kernel) + ToInteger(user);
    const std::uint64_t idleDelta = idleTicks - previousIdle_;
    const std::uint64_t totalDelta = totalTicks - previousTotal_;
    previousIdle_ = idleTicks;
    previousTotal_ = totalTicks;
    if (totalDelta == 0) {
        return 0.0;
    }
    const double busy = 1.0 - static_cast<double>(idleDelta) / static_cast<double>(totalDelta);
    return std::clamp(busy * 100.0, 0.0, 100.0);
}

double WindowsSystemStatsSampler::GpuUsagePercent() {
    void* query = gpuQuery_.load(std::memory_order_acquire);
    if (query == nullptr) {
        return 0.0;
    }
    if (PdhCollectQueryData(static_cast<PDH_HQUERY>(query)) != ERROR_SUCCESS) {
        return 0.0;
    }
    DWORD bufferSize = 0;
    DWORD itemCount = 0;
    const PDH_HCOUNTER counter = static_cast<PDH_HCOUNTER>(gpuCounter_.load(std::memory_order_acquire));
    PDH_STATUS status = PdhGetFormattedCounterArrayW(counter, PDH_FMT_DOUBLE, &bufferSize, &itemCount, nullptr);
    if (status != static_cast<PDH_STATUS>(PDH_MORE_DATA) || bufferSize == 0) {
        return 0.0;
    }
    std::vector<std::uint8_t> buffer(bufferSize);
    auto* items = reinterpret_cast<PDH_FMT_COUNTERVALUE_ITEM_W*>(buffer.data());
    status = PdhGetFormattedCounterArrayW(counter, PDH_FMT_DOUBLE, &bufferSize, &itemCount, items);
    if (status != ERROR_SUCCESS) {
        return 0.0;
    }
    double total = 0.0;
    for (DWORD index = 0; index < itemCount; ++index) {
        total += items[index].FmtValue.doubleValue;
    }
    return std::clamp(total, 0.0, 100.0);
}

}
