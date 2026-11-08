#pragma once

#include <filesystem>
#include <string>

#include <windows.h>

namespace StreamStudio {

inline std::string WideToUtf8(const wchar_t* text, int length = -1) {
    if (text == nullptr) {
        return {};
    }
    const int required = WideCharToMultiByte(CP_UTF8, 0, text, length, nullptr, 0, nullptr, nullptr);
    if (required <= 0) {
        return {};
    }
    std::string result(static_cast<std::size_t>(required), '\0');
    WideCharToMultiByte(CP_UTF8, 0, text, length, result.data(), required, nullptr, nullptr);
    if (length == -1 && !result.empty() && result.back() == '\0') {
        result.pop_back();
    }
    return result;
}

inline std::string PathToUtf8(const std::filesystem::path& path) {
    return WideToUtf8(path.generic_wstring().c_str());
}

}
