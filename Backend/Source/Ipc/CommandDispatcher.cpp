#include "StreamStudio/Ipc/CommandDispatcher.hpp"

namespace StreamStudio {

Status CommandDispatcher::Register(std::unique_ptr<ICommandHandler> handler) {
    std::lock_guard lock(mutex_);
    for (const std::string_view command : handler->Commands()) {
        if (routes_.contains(command)) {
            return Fail(Protocol::ErrorCode::AlreadyExists, "command already registered: " + std::string(command));
        }
    }
    for (const std::string_view command : handler->Commands()) {
        routes_.emplace(std::string(command), handler.get());
    }
    handlers_.push_back(std::move(handler));
    return {};
}

void CommandDispatcher::SetObserver(Observer observer) {
    std::lock_guard lock(mutex_);
    observer_ = std::move(observer);
}

Result<nlohmann::json> CommandDispatcher::Dispatch(const ParsedRequest& request) const {
    ICommandHandler* handler = nullptr;
    Observer observer;
    {
        std::lock_guard lock(mutex_);
        const auto route = routes_.find(request.command);
        if (route == routes_.end()) {
            return Fail(Protocol::ErrorCode::UnknownCommand, "unknown command: " + request.command);
        }
        handler = route->second;
        observer = observer_;
    }
    try {
        auto result = handler->Handle(request.command, request.payload);
        if (result && observer) {
            observer(request.command);
        }
        return result;
    } catch (const std::exception& exception) {
        return Fail(Protocol::ErrorCode::Internal, exception.what());
    }
}

std::string CommandDispatcher::HandleMessage(std::string_view rawMessage) const {
    std::string requestId;
    try {
        const auto request = ProtocolCodec::ParseRequest(rawMessage);
        if (!request) {
            return ProtocolCodec::SerializeFailure("", request.error());
        }
        requestId = request->id;
        const auto result = Dispatch(*request);
        if (!result) {
            return ProtocolCodec::SerializeFailure(request->id, result.error());
        }
        return ProtocolCodec::SerializeSuccess(request->id, *result);
    } catch (const std::exception& exception) {
        return ProtocolCodec::SerializeFailure(requestId, Error{Protocol::ErrorCode::Internal, exception.what()});
    } catch (...) {
        return ProtocolCodec::SerializeFailure(requestId, Error{Protocol::ErrorCode::Internal, "unexpected failure"});
    }
}

}
