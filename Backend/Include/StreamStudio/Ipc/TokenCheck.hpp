#pragma once

#include <string>

namespace StreamStudio {

inline bool UriCarriesToken(const std::string& uri, const std::string& expected) {
    const std::string marker = "token=";
    std::size_t position = std::string::npos;
    for (std::size_t from = 0;;) {
        const auto found = uri.find(marker, from);
        if (found == std::string::npos) {
            break;
        }
        if (found > 0 && (uri[found - 1] == '?' || uri[found - 1] == '&')) {
            position = found;
            break;
        }
        from = found + 1;
    }
    if (position == std::string::npos) {
        return false;
    }
    const auto end = uri.find('&', position);
    const auto start = position + marker.size();
    const std::string supplied = uri.substr(start, end == std::string::npos ? end : end - start);
    if (supplied.size() != expected.size()) {
        return false;
    }
    unsigned char difference = 0;
    for (std::size_t index = 0; index < supplied.size(); ++index) {
        difference |= static_cast<unsigned char>(supplied[index] ^ expected[index]);
    }
    return difference == 0;
}

}
