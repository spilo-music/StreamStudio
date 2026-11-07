#pragma once

#include <atomic>

#include "StreamStudio/Obs/IObsGateway.hpp"
#include "StreamStudio/Streaming/IRecordingManager.hpp"

namespace StreamStudio {

class RecordingManager final : public IRecordingManager {
public:
    explicit RecordingManager(IObsGateway& gateway);
    ~RecordingManager() override;

    Status Start(const std::filesystem::path& path) override;
    Status Stop() override;
    bool IsRecording() const override;

private:
    IObsGateway& gateway_;
    std::atomic<bool> recording_{false};
};

}
