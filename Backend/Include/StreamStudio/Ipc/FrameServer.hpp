#pragma once

#include <mutex>
#include <set>
#include <string>

#include <ixwebsocket/IXWebSocketServer.h>

#include "StreamStudio/Core/Error.hpp"
#include "StreamStudio/Core/Logger.hpp"
#include "StreamStudio/Ipc/IBinaryBroadcaster.hpp"

namespace StreamStudio {

class FrameServer final : public IBinaryBroadcaster {
public:
    FrameServer(int port, std::string authToken, Logger& logger);
    ~FrameServer() override;

    FrameServer(const FrameServer&) = delete;
    FrameServer& operator=(const FrameServer&) = delete;

    Status Start();
    void Stop();
    void BroadcastBinary(const std::string& message) override;

private:
    void HandleMessage(const ix::WebSocketMessagePtr& message, ix::WebSocket& socket);

    std::string authToken_;
    Logger& logger_;
    ix::WebSocketServer server_;
    std::mutex clientsMutex_;
    std::set<ix::WebSocket*> authorizedClients_;
    bool running_{false};
};

}
