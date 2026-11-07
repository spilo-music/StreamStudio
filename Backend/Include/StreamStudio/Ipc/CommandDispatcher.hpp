#pragma once

#include <functional>
#include <map>
#include <memory>
#include <mutex>
#include <string>
#include <string_view>

#include "StreamStudio/Ipc/ICommandHandler.hpp"
#include "StreamStudio/Ipc/ProtocolCodec.hpp"

namespace StreamStudio {

class CommandDispatcher {
public:
    using Observer = std::function<void(std::string_view)>;

    Status Register(std::unique_ptr<ICommandHandler> handler);
    void SetObserver(Observer observer);
    Result<nlohmann::json> Dispatch(const ParsedRequest& request) const;
    std::string HandleMessage(std::string_view rawMessage) const;

private:
    mutable std::mutex mutex_;
    Observer observer_;
    std::map<std::string, ICommandHandler*, std::less<>> routes_;
    std::vector<std::unique_ptr<ICommandHandler>> handlers_;
};

}
