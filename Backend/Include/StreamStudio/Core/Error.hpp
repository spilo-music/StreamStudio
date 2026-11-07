#pragma once

#include <expected>
#include <string>
#include <utility>

#include "StreamStudio/Generated/ProtocolTypes.hpp"

namespace StreamStudio {

struct Error {
    Protocol::ErrorCode code{Protocol::ErrorCode::Internal};
    std::string message;
};

template <typename T>
using Result = std::expected<T, Error>;

using Status = Result<void>;

inline std::unexpected<Error> Fail(Protocol::ErrorCode code, std::string message) {
    return std::unexpected<Error>(Error{code, std::move(message)});
}

}
