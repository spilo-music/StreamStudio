#include "StreamStudio/Ipc/EventPublisher.hpp"

#include "StreamStudio/Ipc/ProtocolCodec.hpp"

namespace StreamStudio {

EventPublisher::EventPublisher(IEventBroadcaster& broadcaster) : broadcaster_(broadcaster) {
    worker_ = std::thread([this] { Drain(); });
}

EventPublisher::~EventPublisher() {
    Stop();
}

void EventPublisher::Publish(std::string_view eventName, nlohmann::json payload) {
    try {
        queue_.Push(ProtocolCodec::SerializeEvent(eventName, payload));
    } catch (...) {
    }
}

void EventPublisher::Stop() {
    queue_.Close();
    if (worker_.joinable()) {
        worker_.join();
    }
}

void EventPublisher::Drain() {
    while (auto message = queue_.Pop()) {
        try {
            broadcaster_.Broadcast(*message);
        } catch (...) {
        }
    }
}

}
