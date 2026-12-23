//! Microphones, and a test that shows whether one hears anything.

use std::sync::Mutex;
use std::sync::mpsc::{Sender, channel};
use std::time::{Duration, Instant};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{Device, Error, ErrorKind, SampleFormat};
use serde::Serialize;
use tauri::State;
use tauri::ipc::Channel;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Microphone {
    id: String,
    name: String,
    is_default: bool,
}

/// The test under way. Dropping the sender ends it.
#[derive(Default)]
pub struct MicrophoneTest(Mutex<Option<Sender<()>>>);

pub fn explain(error: &Error) -> String {
    match error.kind() {
        ErrorKind::PermissionDenied => {
            "Windows does not let desktop apps use the microphone. Allow it in Windows Settings, under Privacy & security, Microphone.".into()
        }
        ErrorKind::DeviceBusy => "Another program is using this microphone alone. Close it, then try again.".into(),
        ErrorKind::DeviceNotAvailable | ErrorKind::StreamInvalidated => "The microphone was disconnected.".into(),
        _ => format!("The microphone could not be used. {error}"),
    }
}

/// The chosen microphone, or the one chosen in Windows when that one is not connected.
pub fn microphone(id: Option<&str>) -> Result<Device, String> {
    let host = cpal::default_host();
    let chosen = id.and_then(|id| id.parse().ok()).and_then(|id| host.device_by_id(&id));
    chosen.or_else(|| host.default_input_device()).ok_or_else(|| "No microphone is connected.".into())
}

#[tauri::command]
pub async fn microphones() -> Result<Vec<Microphone>, String> {
    let list = || {
        let host = cpal::default_host();
        let default = host.default_input_device().and_then(|device| device.id().ok());
        let devices = host.input_devices().map_err(|error| explain(&error))?;
        Ok(devices
            .filter_map(|device| {
                let id = device.id().ok()?;
                let name = device.description().ok()?.name().to_owned();
                Some(Microphone { is_default: Some(&id) == default.as_ref(), id: id.to_string(), name })
            })
            .collect())
    };
    tauri::async_runtime::spawn_blocking(list).await.map_err(|error| error.to_string())?
}

/// How loud it is, from 0 to 1, for the ear: 60 decibels below the loudest is 0.
fn level(peak: f32) -> f32 {
    if peak <= 0.0 { 0.0 } else { (1.0 + 20.0 * peak.log10() / 60.0).clamp(0.0, 1.0) }
}

/// Sends how loud it is, about twenty times a second. The sound itself is neither kept nor sent.
#[tauri::command]
pub async fn microphone_test_start(
    test: State<'_, MicrophoneTest>,
    id: Option<String>,
    levels: Channel<f32>,
) -> Result<(), String> {
    let (stop, stopped) = channel::<()>();
    let (started, ready) = tokio::sync::oneshot::channel();
    // Replacing the sender ends a test that was still running.
    *test.0.lock().unwrap() = Some(stop);
    std::thread::spawn(move || match listen(id.as_deref(), levels) {
        Ok(stream) => {
            let _ = started.send(Ok(()));
            // A forgotten test must not keep the microphone open.
            let _ = stopped.recv_timeout(Duration::from_secs(60));
            drop(stream);
        }
        Err(problem) => drop(started.send(Err(problem))),
    });
    ready.await.unwrap_or_else(|_| Err("The microphone could not be used.".into()))
}

fn listen(id: Option<&str>, levels: Channel<f32>) -> Result<cpal::Stream, String> {
    let device = microphone(id)?;
    let config = device.default_input_config().map_err(|error| explain(&error))?;
    let mut peak = 0.0f32;
    let mut sent = Instant::now();
    let heard = move |samples: &[f32], _: &cpal::InputCallbackInfo| {
        peak = samples.iter().fold(peak, |peak, sample| peak.max(sample.abs()));
        if sent.elapsed() >= Duration::from_millis(50) {
            let _ = levels.send(level(peak));
            (peak, sent) = (0.0, Instant::now());
        }
    };
    // Windows mixes everything in 32-bit floats, whatever the hardware uses.
    if config.sample_format() != SampleFormat::F32 {
        return Err(format!("This microphone uses a format that is not supported ({}).", config.sample_format()));
    }
    let stream = device
        .build_input_stream(config.into(), heard, |error| eprintln!("microphone: {error}"), None)
        .map_err(|error| explain(&error))?;
    stream.play().map_err(|error| explain(&error))?;
    Ok(stream)
}

#[tauri::command]
pub fn microphone_test_stop(test: State<'_, MicrophoneTest>) {
    test.0.lock().unwrap().take();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn levels_follow_the_ear() {
        assert_eq!(level(0.0), 0.0);
        assert_eq!(level(1.0), 1.0);
        assert!((level(0.1) - 2.0 / 3.0).abs() < 0.001);
        assert_eq!(level(0.0001), 0.0);
    }
}
