#include "StreamStudio/Ipc/IpcServer.hpp"

#include <ixwebsocket/IXNetSystem.h>

#include "StreamStudio/Ipc/TokenCheck.hpp"

namespace StreamStudio {

namespace {

constexpr std::size_t kMaxMessageBytes = 1024 * 1024;

}

IpcServer::IpcServer(int port, std::string authToken, const CommandDispatcher& dispatcher, Logger& logger)
    : authToken_(std::move(authToken)),
      dispatcher_(dispatcher),
      logger_(logger),
      server_(port, "127.0.0.1") {
    ix::initNetSystem();
    server_.disablePerMessageDeflate();
    server_.setOnClientMessageCallback(
        [this](std::shared_ptr<ix::ConnectionState>, ix::WebSocket& socket, const ix::WebSocketMessagePtr& message) {
            OnClientMessage(message, socket);
        });
}

IpcServer::~IpcServer() {
    Stop();
    ix::uninitNetSystem();
}

Status IpcServer::Start() {
    const auto [listening, error] = server_.listen();
    if (!listening) {
        return Fail(Protocol::ErrorCode::Internal, "ipc server failed to listen: " + error);
    }
    server_.start();
    running_ = true;
    logger_.Info("Ipc", "listening on 127.0.0.1");
    return {};
}

void IpcServer::Stop() {
    if (!running_) {
        return;
    }
    running_ = false;
    server_.stop();
}

void IpcServer::Broadcast(const std::string& message) {
    std::lock_guard lock(clientsMutex_);
    std::lock_guard sendLock(sendMutex_);
    for (ix::WebSocket* client : authorizedClients_) {
        client->sendText(message);
    }
}

void IpcServer::OnClientMessage(const ix::WebSocketMessagePtr& message, ix::WebSocket& socket) {
    try {
        HandleClientMessage(message, socket);
    } catch (const std::exception& exception) {
        logger_.Error("Ipc", std::string("unhandled error while serving a client: ") + exception.what());
    } catch (...) {
        logger_.Error("Ipc", "unhandled error while serving a client");
    }
}

void IpcServer::HandleClientMessage(const ix::WebSocketMessagePtr& message, ix::WebSocket& socket) {
    switch (message->type) {
        case ix::WebSocketMessageType::Open:
            if (IsAuthorized(message->openInfo.uri)) {
                Authorize(socket);
            } else {
                logger_.Warning("Ipc", "rejected connection with invalid token");
                socket.close(4401, "unauthorized");
            }
            break;
        case ix::WebSocketMessageType::Message:
            if (message->str.size() > kMaxMessageBytes) {
                logger_.Warning("Ipc", "closing connection that sent an oversized message");
                Revoke(socket);
                socket.close(1009, "message too big");
                break;
            }
            if (IsClientAuthorized(socket)) {
                const std::string response = dispatcher_.HandleMessage(message->str);
                std::lock_guard sendLock(sendMutex_);
                socket.sendText(response);
            }
            break;
        case ix::WebSocketMessageType::Close:
            Revoke(socket);
            break;
        default:
            break;
    }
}

bool IpcServer::IsAuthorized(const std::string& uri) const {
    return UriCarriesToken(uri, authToken_);
}

void IpcServer::Authorize(ix::WebSocket& socket) {
    std::lock_guard lock(clientsMutex_);
    authorizedClients_.insert(&socket);
}

void IpcServer::Revoke(ix::WebSocket& socket) {
    std::lock_guard lock(clientsMutex_);
    authorizedClients_.erase(&socket);
}

bool IpcServer::IsClientAuthorized(ix::WebSocket& socket) {
    std::lock_guard lock(clientsMutex_);
    return authorizedClients_.contains(&socket);
}

}
