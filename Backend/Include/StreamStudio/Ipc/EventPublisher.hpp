#pragma once

#include <string>
#include <thread>

#include "StreamStudio/Core/EventQueue.hpp"
#include "StreamStudio/Core/IEventSink.hpp"
#include "StreamStudio/Ipc/IEventBroadcaster.hpp"

namespace StreamStudio {

class EventPublisher final : public IEventSink {
public:
    explicit EventPublisher(IEventBroadcaster& broadcaster);
    ~EventPublisher() override;

    EventPublisher(const EventPublisher&) = delete;
    EventPublisher& operator=(const EventPublisher&) = delete;

    void Publish(std::string_view eventName, nlohmann::json payload) override;
    void Stop();

private:
    void Drain();

    IEventBroadcaster& broadcaster_;
    EventQueue<std::string> queue_;
    std::thread worker_;
};

}
