#pragma once

#include <condition_variable>
#include <deque>
#include <mutex>
#include <optional>
#include <utility>

namespace StreamStudio {

template <typename T>
class EventQueue {
public:
    bool Push(T item) {
        {
            std::lock_guard lock(mutex_);
            if (closed_) {
                return false;
            }
            items_.push_back(std::move(item));
        }
        available_.notify_one();
        return true;
    }

    std::optional<T> Pop() {
        std::unique_lock lock(mutex_);
        available_.wait(lock, [this] { return closed_ || !items_.empty(); });
        if (items_.empty()) {
            return std::nullopt;
        }
        T item = std::move(items_.front());
        items_.pop_front();
        return item;
    }

    void Close() {
        {
            std::lock_guard lock(mutex_);
            closed_ = true;
        }
        available_.notify_all();
    }

private:
    std::mutex mutex_;
    std::condition_variable available_;
    std::deque<T> items_;
    bool closed_{false};
};

}
