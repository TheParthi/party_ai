//! Keeps the session in Windows Credential Manager, which encrypts it for the signed-in Windows user.

use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use windows::Win32::Foundation::{ERROR_NOT_FOUND, ERROR_WRITE_FAULT, FILETIME};
use windows::Win32::Security::Credentials::{
    CRED_FLAGS, CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC, CREDENTIALW, CredDeleteW, CredFree, CredReadW, CredWriteW,
};
use windows::core::{HSTRING, PWSTR};

/// What is needed to continue a session after a restart. The access token is never stored.
#[derive(Clone, Serialize, Deserialize, PartialEq)]
pub struct Saved {
    /// The server that issued the tokens. They are never sent to another one.
    pub backend: String,
    pub refresh: String,
    pub csrf: String,
}

/// Windows can lose a change, or bring an older state back, when several callers use the store at the same moment. It
/// reports success all the same. So this program makes one call at a time, and because other programs use the store
/// too, every change is read back and repeated when it did not hold.
static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());
const ATTEMPTS: u32 = 8;

pub struct Vault {
    target: HSTRING,
}

impl Vault {
    pub fn new(application: &str) -> Self {
        Self { target: HSTRING::from(format!("{application}/session")) }
    }

    pub fn read(&self) -> Option<Saved> {
        let _turn = turn();
        self.find()
    }

    fn find(&self) -> Option<Saved> {
        (0..3).find_map(|attempt| {
            pause(attempt);
            self.read_once()
        })
    }

    pub fn write(&self, saved: &Saved) -> windows::core::Result<()> {
        let _turn = turn();
        for attempt in 0..ATTEMPTS {
            pause(attempt);
            self.write_once(saved)?;
            if self.read_once().as_ref() == Some(saved) {
                return Ok(());
            }
        }
        Err(ERROR_WRITE_FAULT.into())
    }

    pub fn clear(&self) -> windows::core::Result<()> {
        let _turn = turn();
        for attempt in 0..ATTEMPTS {
            pause(attempt);
            self.clear_once()?;
            if self.find().is_none() {
                return Ok(());
            }
        }
        Err(ERROR_WRITE_FAULT.into())
    }

    fn read_once(&self) -> Option<Saved> {
        let mut found: *mut CREDENTIALW = std::ptr::null_mut();
        unsafe { CredReadW(&self.target, CRED_TYPE_GENERIC, None, &mut found) }.ok()?;
        // SAFETY: a successful CredReadW gives a valid credential, which has to be freed with CredFree.
        unsafe {
            let credential = &*found;
            let blob: &[u8] = if credential.CredentialBlob.is_null() {
                &[]
            } else {
                std::slice::from_raw_parts(credential.CredentialBlob, credential.CredentialBlobSize as usize)
            };
            let saved = serde_json::from_slice(blob).ok();
            CredFree(found.cast());
            saved
        }
    }

    fn write_once(&self, saved: &Saved) -> windows::core::Result<()> {
        let mut blob = serde_json::to_vec(saved).expect("plain strings");
        let mut user: Vec<u16> = "QuickAssist AI\0".encode_utf16().collect();
        let credential = CREDENTIALW {
            Flags: CRED_FLAGS(0),
            Type: CRED_TYPE_GENERIC,
            TargetName: PWSTR(self.target.as_ptr().cast_mut()),
            LastWritten: FILETIME::default(),
            CredentialBlobSize: blob.len() as u32,
            CredentialBlob: blob.as_mut_ptr(),
            // Stays on this computer: a roaming credential would leave it.
            Persist: CRED_PERSIST_LOCAL_MACHINE,
            UserName: PWSTR(user.as_mut_ptr()),
            ..Default::default()
        };
        // SAFETY: everything the credential points to outlives the call.
        unsafe { CredWriteW(&credential, 0) }
    }

    fn clear_once(&self) -> windows::core::Result<()> {
        match unsafe { CredDeleteW(&self.target, CRED_TYPE_GENERIC, None) } {
            Err(error) if error.code() == ERROR_NOT_FOUND.to_hresult() => Ok(()),
            result => result,
        }
    }
}

fn turn() -> MutexGuard<'static, ()> {
    ONE_AT_A_TIME.lock().unwrap_or_else(PoisonError::into_inner)
}

fn pause(attempt: u32) {
    if attempt > 0 {
        std::thread::sleep(Duration::from_millis(4 * u64::from(attempt)));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_replaces_and_removes_a_session() {
        let vault = Vault::new("ai.quickassist.desktop.unit-test");
        let first = Saved { backend: "http://localhost:1".into(), refresh: "one".into(), csrf: "a".into() };
        let second = Saved { refresh: "two".into(), ..first.clone() };
        vault.clear().unwrap();
        assert!(vault.read().is_none());
        vault.write(&first).unwrap();
        vault.write(&second).unwrap();
        assert!(vault.read() == Some(second));
        vault.clear().unwrap();
        vault.clear().unwrap();
        assert!(vault.read().is_none());
    }

    #[test]
    fn changes_from_several_threads_all_hold() {
        std::thread::scope(|scope| {
            for number in 0..4 {
                scope.spawn(move || {
                    let vault = Vault::new(&format!("ai.quickassist.desktop.unit-test-busy-{number}"));
                    for round in 0..40 {
                        let saved = Saved { backend: "b".into(), refresh: format!("r{round}"), csrf: "c".into() };
                        vault.write(&saved).unwrap();
                        assert!(vault.read() == Some(saved), "written");
                        vault.clear().unwrap();
                        assert!(vault.read().is_none(), "removed");
                    }
                });
            }
        });
    }
}
