#pragma once

#include <mutex>
#include <string>
#include <vector>

#include "StreamStudio/Audio/IAudioDeviceEnumerator.hpp"
#include "StreamStudio/Core/IEventSink.hpp"
#include "StreamStudio/Sources/ISourceChoiceProvider.hpp"
#include "StreamStudio/Core/Logger.hpp"

class RecordingEventSink final : public StreamStudio::IEventSink {
public:
    void Publish(std::string_view eventName, nlohmann::json payload) override {
        std::lock_guard lock(mutex_);
        names_.emplace_back(eventName);
        payloads_.push_back(std::move(payload));
    }

    std::vector<std::string> Names() const {
        std::lock_guard lock(mutex_);
        return names_;
    }

    std::vector<nlohmann::json> Payloads() const {
        std::lock_guard lock(mutex_);
        return payloads_;
    }

private:
    mutable std::mutex mutex_;
    std::vector<std::string> names_;
    std::vector<nlohmann::json> payloads_;
};

class FakeAudioDeviceEnumerator final : public StreamStudio::IAudioDeviceEnumerator {
public:
    StreamStudio::Result<std::vector<StreamStudio::Protocol::AudioDeviceInfo>> Enumerate() const override {
        using StreamStudio::Protocol::AudioDeviceInfo;
        using StreamStudio::Protocol::AudioDeviceKind;
        return std::vector<AudioDeviceInfo>{
            AudioDeviceInfo{"mic-usb", "USB Microphone", AudioDeviceKind::Input, false},
            AudioDeviceInfo{"mic-headset", "Headset Microphone", AudioDeviceKind::Input, false},
            AudioDeviceInfo{"speakers", "Speakers", AudioDeviceKind::Output, false},
            AudioDeviceInfo{"virtual-mic-out", "Sonar - Microphone (Virtual Audio Device)",
                            AudioDeviceKind::Output, false},
            AudioDeviceInfo{"monitor-hdmi", "LC34G55T (AMD High Definition Audio Device)",
                            AudioDeviceKind::Output, true}};
    }

    std::string DefaultName(StreamStudio::Protocol::AudioDeviceKind kind) const override {
        return kind == StreamStudio::Protocol::AudioDeviceKind::Output ? "Fake Speakers" : "Fake Microphone";
    }
};

class FakeSourceChoiceProvider final : public StreamStudio::ISourceChoiceProvider {
public:
    std::vector<StreamStudio::SourceChoice> Monitors() const override {
        return {StreamStudio::SourceChoice{0, "Display 1: 1920x1080 @ 1920,0"},
                StreamStudio::SourceChoice{1, "Display 2: 2560x1440 @ 0,0 (Primary Monitor)"}};
    }

    std::vector<StreamStudio::SourceChoice> Windows() const override {
        return {StreamStudio::SourceChoice{"Notepad:Notepad:notepad.exe", "[notepad.exe]: Notepad"}};
    }

    std::vector<StreamStudio::SourceChoice> Cameras() const override {
        return {StreamStudio::SourceChoice{"USB\\CAM1", "Webcam"}};
    }
};

inline StreamStudio::Logger MakeSilentLogger() {
    return StreamStudio::Logger(StreamStudio::LogLevel::Error);
}
