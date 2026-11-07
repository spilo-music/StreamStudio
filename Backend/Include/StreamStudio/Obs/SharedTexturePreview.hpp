#pragma once

#include <atomic>
#include <cstdint>
#include <functional>
#include <mutex>
#include <string>
#include <vector>

#include "StreamStudio/Core/Error.hpp"

namespace StreamStudio {

struct SharedPreviewInfo {
    int width{0};
    int height{0};
    std::string pixelFormat;
    std::vector<std::uint64_t> handles;
};

using SharedFrameHandler = std::function<void(int index, std::uint64_t sequence)>;

class SharedTexturePreview {
public:
    SharedTexturePreview() = default;
    ~SharedTexturePreview();

    SharedTexturePreview(const SharedTexturePreview&) = delete;
    SharedTexturePreview& operator=(const SharedTexturePreview&) = delete;

    Result<SharedPreviewInfo> Start(unsigned long targetProcessId, SharedFrameHandler handler);
    void Stop();
    bool IsActive() const;

private:
    struct Resources;

    static void Rendered(void* parameter);
    void CopyFrame();

    mutable std::mutex mutex_;
    Resources* resources_{nullptr};
    SharedFrameHandler handler_;
    std::atomic<bool> active_{false};
    std::atomic<std::uint64_t> sequence_{0};
    int next_{0};
};

}
