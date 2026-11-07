#include "StreamStudio/Sources/WindowsSourceChoiceProvider.hpp"

#include <windows.h>

#include <setupapi.h>

#include <algorithm>
#include <filesystem>
#include <set>

#include "StreamStudio/Utilities/WindowsStrings.hpp"

namespace StreamStudio {

namespace {

const GUID CameraClass = {0xca3e7ab9, 0xb4c3, 0x4ae6, {0x82, 0x51, 0x57, 0x9e, 0xf9, 0x33, 0x89, 0x0f}};
const GUID ImageClass = {0x6bdd1fc6, 0x810f, 0x11d0, {0xbe, 0xc7, 0x08, 0x00, 0x2b, 0xe2, 0x09, 0x2f}};

struct MonitorCollector {
    std::vector<SourceChoice> choices;
};

BOOL CALLBACK CollectMonitor(HMONITOR monitor, HDC, LPRECT, LPARAM context) {
    auto* collector = reinterpret_cast<MonitorCollector*>(context);
    MONITORINFOEXW info{};
    info.cbSize = sizeof(info);
    if (!GetMonitorInfoW(monitor, &info)) {
        return TRUE;
    }
    const int index = static_cast<int>(collector->choices.size());
    const int width = info.rcMonitor.right - info.rcMonitor.left;
    const int height = info.rcMonitor.bottom - info.rcMonitor.top;
    std::string label = "Display " + std::to_string(index + 1) + ": " + std::to_string(width) + "x" +
                        std::to_string(height) + " @ " + std::to_string(info.rcMonitor.left) + "," +
                        std::to_string(info.rcMonitor.top);
    if ((info.dwFlags & MONITORINFOF_PRIMARY) != 0) {
        label += " (Primary Monitor)";
    }
    collector->choices.push_back(SourceChoice{index, label});
    return TRUE;
}

struct WindowCollector {
    std::vector<SourceChoice> choices;
    std::set<std::string> seen;
};

std::string ExecutableName(HWND window) {
    DWORD processId = 0;
    GetWindowThreadProcessId(window, &processId);
    HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, processId);
    if (process == nullptr) {
        return {};
    }
    wchar_t buffer[MAX_PATH * 2]{};
    DWORD length = static_cast<DWORD>(std::size(buffer));
    std::string name;
    if (QueryFullProcessImageNameW(process, 0, buffer, &length)) {
        name = std::filesystem::path(std::wstring(buffer, length)).filename().string();
    }
    CloseHandle(process);
    return name;
}

BOOL CALLBACK CollectWindow(HWND window, LPARAM context) {
    auto* collector = reinterpret_cast<WindowCollector*>(context);
    if (!IsWindowVisible(window) || GetWindow(window, GW_OWNER) != nullptr) {
        return TRUE;
    }
    if ((GetWindowLongW(window, GWL_EXSTYLE) & WS_EX_TOOLWINDOW) != 0) {
        return TRUE;
    }
    const int titleLength = GetWindowTextLengthW(window);
    if (titleLength <= 0) {
        return TRUE;
    }
    std::wstring title(static_cast<std::size_t>(titleLength) + 1, L'\0');
    const int copied = GetWindowTextW(window, title.data(), titleLength + 1);
    wchar_t className[256]{};
    GetClassNameW(window, className, static_cast<int>(std::size(className)));
    const std::string titleText = WideToUtf8(title.c_str(), copied);
    const std::string executable = ExecutableName(window);
    const std::string value = titleText + ":" + WideToUtf8(className) + ":" + executable;
    if (collector->seen.insert(value).second) {
        collector->choices.push_back(SourceChoice{value, "[" + executable + "]: " + titleText});
    }
    return TRUE;
}

std::string DeviceProperty(HDEVINFO set, SP_DEVINFO_DATA& data, DWORD property) {
    wchar_t buffer[512]{};
    DWORD required = 0;
    if (SetupDiGetDeviceRegistryPropertyW(set, &data, property, nullptr, reinterpret_cast<PBYTE>(buffer),
                                          sizeof(buffer), &required)) {
        return WideToUtf8(buffer);
    }
    return {};
}

void CollectCameraClass(const GUID& deviceClass, std::vector<SourceChoice>& destination,
                        std::set<std::string>& seen) {
    HDEVINFO set = SetupDiGetClassDevsW(&deviceClass, nullptr, nullptr, DIGCF_PRESENT);
    if (set == INVALID_HANDLE_VALUE) {
        return;
    }
    SP_DEVINFO_DATA data{};
    data.cbSize = sizeof(data);
    for (DWORD index = 0; SetupDiEnumDeviceInfo(set, index, &data); ++index) {
        std::string name = DeviceProperty(set, data, SPDRP_FRIENDLYNAME);
        if (name.empty()) {
            name = DeviceProperty(set, data, SPDRP_DEVICEDESC);
        }
        wchar_t instance[512]{};
        if (name.empty() || !SetupDiGetDeviceInstanceIdW(set, &data, instance, static_cast<DWORD>(std::size(instance)), nullptr)) {
            continue;
        }
        const std::string identifier = WideToUtf8(instance);
        if (seen.insert(identifier).second) {
            destination.push_back(SourceChoice{identifier, name});
        }
    }
    SetupDiDestroyDeviceInfoList(set);
}

}

std::vector<SourceChoice> WindowsSourceChoiceProvider::Monitors() const {
    MonitorCollector collector;
    EnumDisplayMonitors(nullptr, nullptr, &CollectMonitor, reinterpret_cast<LPARAM>(&collector));
    return std::move(collector.choices);
}

std::vector<SourceChoice> WindowsSourceChoiceProvider::Windows() const {
    WindowCollector collector;
    EnumWindows(&CollectWindow, reinterpret_cast<LPARAM>(&collector));
    std::sort(collector.choices.begin(), collector.choices.end(),
              [](const SourceChoice& left, const SourceChoice& right) { return left.label < right.label; });
    return std::move(collector.choices);
}

std::vector<SourceChoice> WindowsSourceChoiceProvider::Cameras() const {
    std::vector<SourceChoice> choices;
    std::set<std::string> seen;
    CollectCameraClass(CameraClass, choices, seen);
    CollectCameraClass(ImageClass, choices, seen);
    return choices;
}

}
