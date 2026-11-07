#pragma once

#include <memory>
#include <mutex>
#include <set>
#include <string>

#include <ixwebsocket/IXWebSocketServer.h>

#include "StreamStudio/Core/Logger.hpp"
#include "StreamStudio/Ipc/CommandDispatcher.hpp"
#include "StreamStudio/Ipc/IEventBroadcaster.hpp"

namespace StreamStudio {

class IpcServer final : public IEventBroadcaster {
public:
    IpcServer(int port, std::string authToken, const CommandDispatcher& dispatcher, Logger& logger);
    ~IpcServer() override;

    IpcServer(const IpcServer&) = delete;
    IpcServer& operator=(const IpcServer&) = delete;

    Status Start();
    void Stop();
    void Broadcast(const std::string& message) override;

private:
    void OnClientMessage(const ix::WebSocketMessagePtr& message, ix::WebSocket& socket);
    void HandleClientMessage(const ix::WebSocketMessagePtr& message, ix::WebSocket& socket);
    bool IsAuthorized(const std::string& uri) const;
    void Authorize(ix::WebSocket& socket);
    void Revoke(ix::WebSocket& socket);
    bool IsClientAuthorized(ix::WebSocket& socket);

    std::string authToken_;
    const CommandDispatcher& dispatcher_;
    Logger& logger_;
    ix::WebSocketServer server_;
    std::mutex clientsMutex_;
    std::mutex sendMutex_;
    std::set<ix::WebSocket*> authorizedClients_;
    bool running_{false};
};

}
