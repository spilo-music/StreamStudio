#include "StreamStudio/Streaming/StatsCollector.hpp"

namespace StreamStudio {

StatsCollector::StatsCollector(IObsGateway& gateway, IStreamOutputManager& stream, IRecordingManager& recording,
                               ISystemStatsSampler& sampler)
    : gateway_(gateway), stream_(stream), recording_(recording), sampler_(sampler) {}

Protocol::StatsSnapshot StatsCollector::Collect() {
    std::lock_guard lock(mutex_);
    const OutputCounters counters = gateway_.ReadCounters();
    const auto now = std::chrono::steady_clock::now();
    const double elapsed = std::chrono::duration<double>(now - previousTime_).count();

    double bitrateKbps = 0.0;
    if (elapsed > 0.0 && counters.streamedBytes >= previousBytes_) {
        bitrateKbps = static_cast<double>(counters.streamedBytes - previousBytes_) * 8.0 / 1000.0 / elapsed;
    }
    previousBytes_ = counters.streamedBytes;
    previousTime_ = now;

    Protocol::StatsSnapshot snapshot;
    snapshot.fps = counters.framesPerSecond;
    snapshot.totalFrames = static_cast<std::int64_t>(counters.totalFrames);
    snapshot.droppedFrames = static_cast<std::int64_t>(counters.droppedFrames);
    snapshot.laggedFrames = static_cast<std::int64_t>(counters.laggedFrames);
    snapshot.networkDroppedFrames = static_cast<std::int64_t>(counters.networkDroppedFrames);
    snapshot.congestion = counters.congestion;
    snapshot.bitrateKbps = bitrateKbps;
    snapshot.cpuUsagePercent = sampler_.CpuUsagePercent();
    snapshot.gpuUsagePercent = sampler_.GpuUsagePercent();
    snapshot.streamState = stream_.State();
    snapshot.isRecording = recording_.IsRecording();
    snapshot.uptimeSeconds = stream_.LiveDuration().count();
    return snapshot;
}

}
