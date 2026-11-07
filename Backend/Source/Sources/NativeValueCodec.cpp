#include "StreamStudio/Sources/NativeValueCodec.hpp"

#include <algorithm>
#include <cstdio>
#include <map>

namespace StreamStudio {

namespace {

using nlohmann::json;
using Protocol::PropertyDefinition;
using Protocol::PropertyType;

constexpr std::int64_t FontBold = 1;
constexpr std::int64_t FontItalic = 2;
constexpr std::int64_t FontUnderline = 4;
constexpr std::int64_t FontStrikeout = 8;

struct FontKey {
    std::string object;
    std::string field;
};

bool SplitFontKey(const std::string& key, FontKey& result) {
    const auto dot = key.find('.');
    if (dot == std::string::npos || dot == 0 || dot + 1 >= key.size()) {
        return false;
    }
    result = FontKey{key.substr(0, dot), key.substr(dot + 1)};
    return true;
}

std::int64_t FlagFor(const std::string& field) {
    if (field == "bold") {
        return FontBold;
    }
    if (field == "italic") {
        return FontItalic;
    }
    if (field == "underline") {
        return FontUnderline;
    }
    if (field == "strikeout") {
        return FontStrikeout;
    }
    return 0;
}

json FontFieldToUi(const json& object, const std::string& field) {
    if (field == "face") {
        return object.value("face", std::string("Arial"));
    }
    if (field == "size") {
        return object.value("size", static_cast<std::int64_t>(36));
    }
    const std::int64_t flag = FlagFor(field);
    return flag != 0 && (object.value("flags", static_cast<std::int64_t>(0)) & flag) != 0;
}

}

std::string NativeValueCodec::ColorToHex(std::int64_t nativeColor) {
    const auto red = static_cast<unsigned>(nativeColor & 0xFF);
    const auto green = static_cast<unsigned>((nativeColor >> 8) & 0xFF);
    const auto blue = static_cast<unsigned>((nativeColor >> 16) & 0xFF);
    char buffer[8];
    std::snprintf(buffer, sizeof(buffer), "#%02X%02X%02X", red, green, blue);
    return buffer;
}

std::int64_t NativeValueCodec::HexToColor(const std::string& hex, std::int64_t previous) {
    unsigned red = 0;
    unsigned green = 0;
    unsigned blue = 0;
    if (hex.size() != 7 || std::sscanf(hex.c_str(), "#%2x%2x%2x", &red, &green, &blue) != 3) {
        return previous;
    }
    const std::int64_t alpha = (previous >> 24) & 0xFF;
    return ((alpha == 0 ? 0xFF : alpha) << 24) | (static_cast<std::int64_t>(blue) << 16) |
           (static_cast<std::int64_t>(green) << 8) | static_cast<std::int64_t>(red);
}

json NativeValueCodec::ToUi(const std::vector<PropertyDefinition>& definitions, const json& native) {
    json ui = json::object();
    for (const auto& definition : definitions) {
        FontKey font;
        if (SplitFontKey(definition.key, font)) {
            const auto object = native.find(font.object);
            if (object != native.end() && object->is_object()) {
                ui[definition.key] = FontFieldToUi(*object, font.field);
            }
            continue;
        }
        const auto value = native.find(definition.key);
        if (value == native.end() || value->is_null()) {
            continue;
        }
        if (definition.type == PropertyType::Color && value->is_number_integer()) {
            ui[definition.key] = ColorToHex(value->get<std::int64_t>());
        } else {
            ui[definition.key] = *value;
        }
    }
    for (const auto& [key, value] : native.items()) {
        if (!ui.contains(key) && !value.is_object()) {
            const bool declared = std::any_of(definitions.begin(), definitions.end(),
                                              [&key](const PropertyDefinition& candidate) {
                                                  return candidate.key == key;
                                              });
            if (!declared) {
                ui[key] = value;
            }
        }
    }
    return ui;
}

json NativeValueCodec::ToNative(const std::vector<PropertyDefinition>& definitions, const json& ui,
                                const json& currentNative) {
    json native = json::object();
    std::map<std::string, json> fonts;
    for (const auto& [key, value] : ui.items()) {
        FontKey font;
        if (SplitFontKey(key, font)) {
            auto entry = fonts.find(font.object);
            if (entry == fonts.end()) {
                const auto existing = currentNative.find(font.object);
                entry = fonts.emplace(font.object,
                                      existing != currentNative.end() && existing->is_object() ? *existing
                                                                                               : json::object())
                            .first;
            }
            json& object = entry->second;
            if (font.field == "face" || font.field == "size") {
                object[font.field] = value;
            } else if (const std::int64_t flag = FlagFor(font.field); flag != 0) {
                std::int64_t flags = object.value("flags", static_cast<std::int64_t>(0));
                flags = value.is_boolean() && value.get<bool>() ? (flags | flag) : (flags & ~flag);
                object["flags"] = flags;
            }
            continue;
        }
        const auto definition = std::find_if(definitions.begin(), definitions.end(),
                                             [&key](const PropertyDefinition& candidate) {
                                                 return candidate.key == key;
                                             });
        if (definition != definitions.end() && definition->type == PropertyType::Color && value.is_string()) {
            const auto previous = currentNative.find(key);
            const std::int64_t before =
                previous != currentNative.end() && previous->is_number_integer() ? previous->get<std::int64_t>() : 0;
            native[key] = HexToColor(value.get<std::string>(), before);
        } else {
            native[key] = value;
        }
    }
    for (auto& [name, object] : fonts) {
        native[name] = std::move(object);
    }
    return native;
}

}
