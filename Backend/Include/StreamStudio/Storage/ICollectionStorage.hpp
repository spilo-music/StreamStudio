#pragma once

#include <optional>
#include <string>

#include "StreamStudio/Core/Error.hpp"

namespace StreamStudio {

class ICollectionStorage {
public:
    virtual ~ICollectionStorage() = default;

    virtual Result<std::optional<std::string>> Read() = 0;
    virtual Status Write(const std::string& contents) = 0;
    virtual Status Erase() = 0;
};

}
