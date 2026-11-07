#pragma once

#include <string_view>

#include <nlohmann/json.hpp>

namespace StreamStudio {

class IEventSink {
public:
    virtual ~IEventSink() = default;
    virtual void Publish(std::string_view eventName, nlohmann::json payload) = 0;
};

}
