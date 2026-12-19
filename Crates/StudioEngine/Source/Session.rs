//! Serialize capture transitions without tying the backend to a desktop event loop.
use std::sync::{Mutex, MutexGuard, TryLockError};

pub struct Session<T>(Mutex<Option<T>>);
impl<T> Default for Session<T> {
    fn default() -> Self {
        Self(Mutex::new(None))
    }
}
impl<T> Session<T> {
    pub fn lock(&self) -> Result<MutexGuard<'_, Option<T>>, String> {
        self.0.lock().map_err(|_| "Capture unavailable".into())
    }
    pub fn try_lock(&self) -> Result<Option<MutexGuard<'_, Option<T>>>, String> {
        match self.0.try_lock() {
            Ok(slot) => Ok(Some(slot)),
            Err(TryLockError::WouldBlock) => Ok(None),
            Err(_) => Err("Capture unavailable".into()),
        }
    }
    pub fn is_active(&self) -> Result<bool, String> {
        Ok(self.lock()?.is_some())
    }
    pub fn idle(&self) -> bool {
        matches!(self.try_lock(),Ok(Some(slot)) if slot.is_none())
    }
    pub fn while_idle<R>(&self, work: impl FnOnce() -> Result<R, String>) -> Result<R, String> {
        let guard = self.try_lock()?.ok_or("Capture busy")?;
        if guard.is_some() {
            return Err("Stop capture before running the test".into());
        }
        work()
    }
    pub fn start(&self, open: impl FnOnce() -> Result<T, String>) -> Result<(), String> {
        let mut slot = self.lock()?;
        if slot.is_some() {
            return Err("Stop the current capture first".into());
        }
        *slot = Some(open()?);
        Ok(())
    }
    pub fn stop<R>(
        &self,
        close: impl FnOnce(T) -> Result<Option<R>, String>,
    ) -> Result<Option<R>, String> {
        let mut slot = self.lock()?;
        match slot.take() {
            Some(active) => close(active),
            None => Ok(None),
        }
    }
}

#[test]
fn failed_open_or_close_releases_the_session() {
    let session = Session::default();
    assert!(session.start(|| Err("offline".into())).is_err());
    session.start(|| Ok(42)).unwrap();
    assert!(!session.idle());
    assert!(session.while_idle(|| Ok(())).is_err());
    assert!(session.start(|| panic!("double open")).is_err());
    assert!(session.stop::<i32>(|_| Err("flush".into())).is_err());
    session.start(|| Ok(7)).unwrap();
    assert_eq!(
        session
            .stop(|n| {
                assert!(session.try_lock()?.is_none());
                Ok(Some(n))
            })
            .unwrap(),
        Some(7)
    );
    assert!(session.idle());
    session
        .while_idle(|| {
            assert!(!session.idle());
            Ok(())
        })
        .unwrap();
    assert_eq!(
        session.stop::<i32>(|_| panic!("double close")).unwrap(),
        None
    );
}
