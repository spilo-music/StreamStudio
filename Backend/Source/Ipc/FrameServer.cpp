#include "StreamStudio/Ipc/FrameServer.hpp"

#include <ixwebsocket/IXNetSystem.h>

#include "StreamStudio/Core/Error.hpp"
#include "StreamStudio/Ipc/TokenCheck.hpp"

namespace StreamStudio {

namespace {

constexpr std::size_t MaximumBufferedBytes = 32 * 1024 * 1024;

}

FrameServer::FrameServer(int port, std::string authToken, Logger& logger)
    : authToken_(std::move(authToken)), logger_(logger), server_(port, "127.0.0.1") {
    ix::initNetSystem();
    server_.disablePerMessageDeflate();
    server_.setOnClientMessageCallback(
        [this](std::shared_ptr<ix::ConnectionState>, ix::WebSocket& socket, const ix::WebSocketMessagePtr& message) {
            try {
                HandleMessage(message, socket);
            } catch (...) {
            }
        });
}

FrameServer::~FrameServer() {
    Stop();
    ix::uninitNetSystem();
}

Status FrameServer::Start() {
    const auto [listening, error] = server_.listen();
    if (!listening) {
        return Fail(Protocol::ErrorCode::Internal, "frame server failed to listen: " + error);
    }
    server_.start();
    running_ = true;
    logger_.Info("Frames", "listening on 127.0.0.1");
    return {};
}

void FrameServer::Stop() {
    if (!running_) {
        return;
    }
    running_ = false;
    server_.stop();
}

void FrameServer::BroadcastBinary(const std::string& message) {
    std::lock_guard lock(clientsMutex_);
    for (ix::WebSocket* client : authorizedClients_) {
        if (client->bufferedAmount() > MaximumBufferedBytes) {
            continue;
        }
        client->sendBinary(message);
    }
}

void FrameServer::HandleMessage(const ix::WebSocketMessagePtr& message, ix::WebSocket& socket) {
    switch (message->type) {
        case ix::WebSocketMessageType::Open:
            if (UriCarriesToken(message->openInfo.uri, authToken_)) {
                std::lock_guard lock(clientsMutex_);
                authorizedClients_.insert(&socket);
            } else {
                logger_.Warning("Frames", "rejected connection with invalid token");
                socket.close(4401, "unauthorized");
            }
            break;
        case ix::WebSocketMessageType::Close: {
            std::lock_guard lock(clientsMutex_);
            authorizedClients_.erase(&socket);
            break;
        }
        default:
            break;
    }
}

}
