#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include <nlohmann/json.hpp>

#include "StreamStudio/Core/Error.hpp"

namespace StreamStudio {

class NativeValueCodec {
public:
    static std::string ColorToHex(std::int64_t nativeColor);
    static std::int64_t HexToColor(const std::string& hex, std::int64_t previous);

    static nlohmann::json ToUi(const std::vector<Protocol::PropertyDefinition>& definitions,
                               const nlohmann::json& native);

    static nlohmann::json ToNative(const std::vector<Protocol::PropertyDefinition>& definitions,
                                   const nlohmann::json& ui, const nlohmann::json& currentNative);
};

}
