use std::sync::Mutex;

/// One pending preview frame. A slow consumer cannot grow the capture queue.
pub struct LatestFrame<T>(Mutex<Option<T>>);

impl<T> Default for LatestFrame<T> {
    fn default() -> Self {
        Self(Mutex::new(None))
    }
}

impl<T> LatestFrame<T> {
    /// Never wait on the capture callback. Release stale frames outside the lock.
    pub fn publish(&self, frame: T) {
        if let Ok(mut slot) = self.0.try_lock() {
            let stale = slot.replace(frame);
            drop(slot);
            drop(stale);
        }
    }

    /// Take the newest frame once. The consumer performs conversion after unlocking.
    pub fn take(&self) -> Option<T> {
        self.0.try_lock().ok()?.take()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn slow_renderer_sees_only_the_latest_frame() {
        let slot = LatestFrame::default();
        for n in 0..1000 {
            slot.publish(n)
        }
        assert_eq!(slot.take(), Some(999));
        assert_eq!(slot.take(), None);
    }
    #[test]
    fn contention_does_not_block_capture() {
        let slot = LatestFrame::default();
        slot.publish(1);
        let lock = slot.0.lock().unwrap();
        slot.publish(2);
        drop(lock);
        assert_eq!(slot.take(), Some(1));
    }
}
