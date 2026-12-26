//! Listening to a meeting: the microphone, and what the computer plays. Both go to the server, which gives text back.
//!
//! The sound is never written to a file. The connection is made here, so that the token does not reach a window.

use std::collections::VecDeque;
use std::sync::{Arc, Mutex, mpsc};
use std::time::Duration;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{SampleFormat, Stream};
use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State, WebviewWindow};
use tokio::sync::mpsc as async_mpsc;
use tokio::time::Instant;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async};

use crate::audio::{explain, microphone};
use crate::session::Session;
use crate::settings::Store;
use crate::windows::show_listening;

/// Samples a second that the server takes.
const RATE: u32 = 16_000;
/// Samples in one message: a tenth of a second.
const PIECE: usize = 1_600;
/// Messages that may wait while the connection is slow. Older sound is of no use.
const MAX_WAITING: usize = 200;
/// Messages of each source that are kept while there is no connection. Through the internet it takes a second or two to make
/// one, and what is said meanwhile counts too. The server lets 20 seconds wait, so 15 leave room for what follows.
const KEPT: usize = 150;
const RETRIES: u32 = 8;
/// After stopping, the last words may take this long.
const LAST_WORDS: Duration = Duration::from_secs(8);

const NO_ANSWER: &str = "Your server does not answer. Check that it is running and try again.";
const LOST: &str = "The connection to your server was lost. What was said so far is still here.";

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Source {
    Microphone,
    /// What the computer plays.
    Meeting,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Order {
    Pause,
    Resume,
    Stop,
    /// Something went wrong with the sound.
    #[serde(skip)]
    Fail(String),
}

/// Whoever listens now, and the window it belongs to. Orders of an earlier one go nowhere.
#[derive(Default)]
pub struct Listening(Mutex<Option<(async_mpsc::UnboundedSender<Order>, String)>>);

impl Listening {
    /// Gives false when nobody listens.
    fn order(&self, order: Order) -> bool {
        self.0.lock().unwrap().as_ref().is_some_and(|(orders, _)| orders.send(order).is_ok())
    }

    pub fn end(&self, app: &AppHandle) {
        let owner = self.0.lock().unwrap().as_ref().map(|(_, owner)| owner.clone());
        if self.order(Order::Stop)
            && let Some(owner) = owner
        {
            show_listening(app, &owner, false);
        }
    }

    /// This window listens now.
    pub fn is_from(&self, window: &str) -> bool {
        self.0.lock().unwrap().as_ref().is_some_and(|(orders, owner)| !orders.is_closed() && owner == window)
    }
}

/// Turns sound of any rate and number of channels into messages for the server.
struct Shaper {
    /// Position of the source in the first message.
    index: u8,
    channels: usize,
    /// Input samples for each output sample.
    step: f64,
    /// Where the next output sample lies in `heard`.
    at: f64,
    heard: Vec<f32>,
    piece: Vec<u8>,
}

impl Shaper {
    /// Zero crossings of the filter on each side. More would be sharper and slower.
    const REACH: f64 = 8.0;

    fn new(index: u8, rate: u32, channels: u16) -> Self {
        let step = f64::from(rate) / f64::from(RATE);
        let half = (Self::REACH * step.max(1.0)).ceil();
        // Silence before the beginning, so that the filter has something to look back at.
        Self { index, channels: channels.max(1).into(), step, at: half, heard: vec![0.0; half as usize], piece: vec![index] }
    }

    /// A low-pass filter at the lower of the two rates, so that high tones do not come back as wrong low ones.
    fn sample(&self, at: f64) -> f32 {
        let width = self.step.max(1.0);
        let half = Self::REACH * width;
        let (first, last) = ((at - half).ceil().max(0.0) as usize, (at + half).floor() as usize);
        let mut sum = 0.0;
        for (offset, value) in self.heard[first..=last.min(self.heard.len() - 1)].iter().enumerate() {
            let x = ((first + offset) as f64 - at) / width;
            let wave = if x == 0.0 { 1.0 } else { (std::f64::consts::PI * x).sin() / (std::f64::consts::PI * x) };
            let window = 0.5 + 0.5 * (std::f64::consts::PI * x / Self::REACH).cos();
            sum += f64::from(*value) * wave * window / width;
        }
        sum as f32
    }

    fn take(&mut self, sound: &[f32], mut give: impl FnMut(Vec<u8>)) {
        self.heard.extend(sound.chunks(self.channels).map(|frame| frame.iter().sum::<f32>() / frame.len() as f32));
        let half = Self::REACH * self.step.max(1.0);
        while self.at + half < self.heard.len() as f64 {
            let value = (self.sample(self.at).clamp(-1.0, 1.0) * f32::from(i16::MAX)) as i16;
            self.piece.extend(value.to_le_bytes());
            if self.piece.len() == 1 + PIECE * 2 {
                give(std::mem::replace(&mut self.piece, vec![self.index]));
            }
            self.at += self.step;
        }
        let done = (self.at - half).floor().max(0.0) as usize;
        self.heard.drain(..done);
        self.at -= done as f64;
    }
}

type Sounds = async_mpsc::Sender<Vec<u8>>;
type Orders = async_mpsc::UnboundedSender<Order>;

/// One source on its way to the server.
///
/// While the computer plays nothing, Windows gives no sound at all, not even silence. The server hears the end of a sentence
/// by the silence after it, so that silence is added here. Without it the server waits longer, and the last sound of the
/// sentence, less than one message, stays behind.
struct Line {
    shaper: Shaper,
    sounds: Sounds,
    rate: u32,
    last: std::time::Instant,
    added: Duration,
}

/// Whoever records gives sound to a line, and `keep_until` gives it silence.
type SharedLine = Arc<Mutex<Line>>;

impl Line {
    /// Sound that is missing for less time than this is only late.
    const LATE: Duration = Duration::from_millis(200);
    /// More than ends a sentence. After it nothing is sent, so a computer that plays nothing uses up nothing.
    const ENOUGH: Duration = Duration::from_millis(1_000);

    fn new(index: u8, rate: u32, channels: u16, sounds: Sounds) -> Self {
        // There is nothing to end before the first sound.
        Self { shaper: Shaper::new(index, rate, channels), sounds, rate, last: std::time::Instant::now(), added: Self::ENOUGH }
    }

    fn hear(&mut self, sound: &[f32], now: std::time::Instant) {
        (self.last, self.added) = (now, Duration::ZERO);
        self.shaper.take(sound, |piece| drop(self.sounds.try_send(piece)));
    }

    fn fill(&mut self, now: std::time::Instant) {
        let quiet = now.saturating_duration_since(self.last);
        let missing = quiet.min(Self::ENOUGH).saturating_sub(self.added);
        if quiet < Self::LATE || missing.is_zero() {
            return;
        }
        self.added += missing;
        let frames = (missing.as_secs_f64() * f64::from(self.rate)).round() as usize;
        self.shaper.take(&vec![0.0; frames * self.shaper.channels], |piece| drop(self.sounds.try_send(piece)));
    }
}

/// Waits until listening ends, and adds silence where it is missing.
fn keep_until(closed: &mpsc::Receiver<()>, lines: &[SharedLine]) {
    while closed.recv_timeout(Duration::from_millis(50)) == Err(mpsc::RecvTimeoutError::Timeout) {
        for line in lines {
            line.lock().unwrap().fill(std::time::Instant::now());
        }
    }
}

fn open(source: Source, index: u8, chosen: Option<&str>, sounds: Sounds, orders: Orders) -> Result<(Stream, SharedLine), String> {
    let (device, config) = match source {
        Source::Microphone => {
            let device = microphone(chosen)?;
            let config = device.default_input_config();
            (device, config)
        }
        // Windows lets a program hear what a speaker plays by recording from the speaker.
        Source::Meeting => {
            let device = cpal::default_host().default_output_device().ok_or("No speaker or headphones are connected.")?;
            let config = device.default_output_config();
            (device, config)
        }
    };
    let config = config.map_err(|error| explain(&error))?;
    if config.sample_format() != SampleFormat::F32 {
        return Err(format!("This device uses a format that is not supported ({}).", config.sample_format()));
    }
    let line = Arc::new(Mutex::new(Line::new(index, config.sample_rate(), config.channels(), sounds)));
    let given = line.clone();
    let heard = move |sound: &[f32], _: &cpal::InputCallbackInfo| given.lock().unwrap().hear(sound, std::time::Instant::now());
    let failed = move |error: cpal::Error| {
        eprintln!("listening: {error}");
        let problem = match source {
            Source::Microphone => "The microphone was disconnected, so listening has ended.",
            Source::Meeting => "The speaker or headphones were changed, so listening has ended. Start it again.",
        };
        if matches!(error.kind(), cpal::ErrorKind::DeviceNotAvailable | cpal::ErrorKind::StreamInvalidated) {
            let _ = orders.send(Order::Fail(problem.into()));
        }
    };
    let stream = device.build_input_stream(config.into(), heard, failed, None).map_err(|error| explain(&error))?;
    stream.play().map_err(|error| explain(&error))?;
    Ok((stream, line))
}

/// Tests of the application must not listen to the person who works at the computer, so they give a recording instead.
#[cfg(debug_assertions)]
fn recording() -> Option<Vec<f32>> {
    let file = std::fs::read(std::env::var_os("QUICKASSIST_TEST_SOUND")?).ok()?;
    let start = file.windows(4).position(|four| four == b"data")? + 8;
    Some(file[start..].as_chunks::<2>().0.iter().map(|two| f32::from(i16::from_le_bytes(*two)) / 32768.0).collect())
}

/// Until `closed` ends, in real time. Only the meeting speaks.
#[cfg(debug_assertions)]
fn play(recording: &[f32], sources: &[Source], sounds: &Sounds, closed: &mpsc::Receiver<()>) {
    let Some(index) = sources.iter().position(|source| *source == Source::Meeting) else {
        let _ = closed.recv();
        return;
    };
    let line = Arc::new(Mutex::new(Line::new(index as u8, RATE, 1, sounds.clone())));
    let began = std::time::Instant::now();
    for (count, part) in (1..).zip(recording.chunks(PIECE)) {
        line.lock().unwrap().hear(part, std::time::Instant::now());
        if closed.recv_timeout((began + Duration::from_millis(100) * count).saturating_duration_since(std::time::Instant::now()))
            != Err(mpsc::RecvTimeoutError::Timeout)
        {
            return;
        }
    }
    keep_until(closed, &[line]);
}

type Socket = WebSocketStream<MaybeTlsStream<tokio::net::TcpStream>>;

enum Refusal {
    /// The token is too old.
    Token,
    Other(String),
}

/// The next event of the server, or `None` when the connection is gone.
async fn next(socket: &mut Socket) -> Option<Value> {
    loop {
        match socket.next().await? {
            Ok(Message::Text(text)) => return serde_json::from_str(&text).ok(),
            Ok(Message::Close(_)) | Err(_) => return None,
            Ok(_) => {}
        }
    }
}

fn refusal(event: &Value) -> Option<Refusal> {
    (event["type"] == "problem").then(|| match event["code"].as_str() {
        Some("token_expired" | "invalid_token" | "unauthenticated") => Refusal::Token,
        _ => Refusal::Other(event["message"].as_str().unwrap_or(LOST).into()),
    })
}

/// `Ok(None)` when the server cannot be reached.
async fn connect(backend: &str, token: &str, sources: &[Source]) -> Result<Option<(Socket, Value)>, Refusal> {
    let address = format!("{}/api/v1/speech/stream", backend.replacen("http", "ws", 1));
    let attempt = async {
        let (mut socket, _) = connect_async(address).await.ok()?;
        let start = json!({ "token": token, "sources": sources }).to_string();
        socket.send(Message::text(start)).await.ok()?;
        let event = next(&mut socket).await?;
        Some((socket, event))
    };
    // The server loads its model for the first one who listens.
    let Ok(Some((socket, event))) = tokio::time::timeout(Duration::from_secs(30), attempt).await else { return Ok(None) };
    match refusal(&event) {
        Some(refusal) => Err(refusal),
        None => Ok(Some((socket, event))),
    }
}

/// Connects, with a new token when the first is too old.
async fn connect_as_user(app: &AppHandle, sources: &[Source]) -> Result<Option<(Socket, Value)>, String> {
    let session = app.state::<Session>();
    let backend = app.state::<Store>().get().backend_url;
    let mut token = match session.access() {
        Some(token) => token,
        None => session.renew_access(app).await.ok_or("Sign in again to go on listening.")?,
    };
    for _ in 0..2 {
        match connect(&backend, &token, sources).await {
            Ok(connection) => return Ok(connection),
            Err(Refusal::Other(problem)) => return Err(problem),
            Err(Refusal::Token) => {
                token = session.renew_access(app).await.ok_or("Sign in again to go on listening.")?;
            }
        }
    }
    Err("Sign in again to go on listening.".into())
}

struct Talk {
    app: AppHandle,
    sources: Vec<Source>,
    events: Channel<Value>,
    sounds: async_mpsc::Receiver<Vec<u8>>,
    /// Heard while there was no connection. It goes to the server first.
    kept: VecDeque<Vec<u8>>,
    orders: async_mpsc::UnboundedReceiver<Order>,
    /// Dropping it closes the microphone and the speaker.
    devices: Option<mpsc::Sender<()>>,
    paused: bool,
}

impl Talk {
    /// Gives why it ended, or nothing when the user stopped it.
    async fn run(&mut self) -> Result<(), String> {
        let mut failures = 0;
        let mut is_first = true;
        let most = KEPT * self.sources.len();
        loop {
            let connection = tokio::select! {
                connection = connect_as_user(&self.app, &self.sources) => connection?,
                ended = wait_for_end(&mut self.orders, &mut self.paused, &mut self.sounds, &mut self.kept, most) => return ended,
            };
            if let Some((mut socket, ready)) = connection {
                failures = 0;
                is_first = false;
                let _ = self.events.send(ready);
                if self.serve(&mut socket).await? {
                    return Ok(());
                }
                let _ = self.events.send(json!({ "type": "interrupted" }));
            } else if is_first {
                return Err(NO_ANSWER.into());
            }
            failures += 1;
            if failures > RETRIES {
                return Err(LOST.into());
            }
            let wait = Duration::from_millis(500 * 2u64.pow(failures - 1)).min(Duration::from_secs(15));
            tokio::select! {
                _ = tokio::time::sleep(wait) => {}
                ended = wait_for_end(&mut self.orders, &mut self.paused, &mut self.sounds, &mut self.kept, most) => return ended,
            }
        }
    }

    /// Gives true when the user stopped, false when the connection broke.
    async fn serve(&mut self, socket: &mut Socket) -> Result<bool, String> {
        let command = |name: &str| Message::text(json!({ "command": name }).to_string());
        if self.paused && socket.send(command("pause")).await.is_err() {
            return Ok(false);
        }
        let mut until: Option<Instant> = None;
        loop {
            let sent = tokio::select! {
                order = self.orders.recv() => match order {
                    Some(Order::Pause) => { self.paused = true; socket.send(command("pause")).await }
                    Some(Order::Resume) => { self.paused = false; socket.send(command("resume")).await }
                    Some(Order::Fail(problem)) if until.is_none() => return Err(problem),
                    Some(Order::Stop) if until.is_none() => {
                        // The devices close at once. Only the last words are still waited for.
                        self.devices = None;
                        until = Some(Instant::now() + LAST_WORDS);
                        socket.send(command("stop")).await
                    }
                    Some(_) => Ok(()),
                    None => return Ok(true),
                },
                Some(sound) = next_sound(&mut self.kept, &mut self.sounds), if until.is_none() => {
                    if self.paused { Ok(()) } else { socket.send(Message::binary(sound)).await }
                }
                event = next(socket) => match event {
                    Some(event) => match refusal(&event) {
                        Some(Refusal::Other(problem)) => return Err(problem),
                        Some(Refusal::Token) => return Err(event["message"].as_str().unwrap_or(LOST).into()),
                        None => { let _ = self.events.send(event); Ok(()) }
                    },
                    None => return Ok(until.is_some()),
                },
                _ = tokio::time::sleep_until(until.unwrap_or_else(Instant::now)), if until.is_some() => return Ok(true),
            };
            if sent.is_err() {
                return Ok(until.is_some());
            }
        }
    }
}

async fn next_sound(kept: &mut VecDeque<Vec<u8>>, sounds: &mut async_mpsc::Receiver<Vec<u8>>) -> Option<Vec<u8>> {
    match kept.pop_front() {
        Some(sound) => Some(sound),
        None => sounds.recv().await,
    }
}

/// While there is no connection: follows orders and keeps the newest sound. Returns when listening is over.
async fn wait_for_end(
    orders: &mut async_mpsc::UnboundedReceiver<Order>,
    paused: &mut bool,
    sounds: &mut async_mpsc::Receiver<Vec<u8>>,
    kept: &mut VecDeque<Vec<u8>>,
    most: usize,
) -> Result<(), String> {
    loop {
        tokio::select! {
            order = orders.recv() => match order {
                Some(Order::Pause) => *paused = true,
                Some(Order::Resume) => *paused = false,
                Some(Order::Fail(problem)) => return Err(problem),
                Some(Order::Stop) | None => return Ok(()),
            },
            Some(sound) = sounds.recv() => if !*paused {
                kept.push_back(sound);
                if kept.len() > most {
                    kept.pop_front();
                }
            }
        }
    }
}

/// Starts to listen after the user has pressed the button. `events` gets what the server hears, and `ended` at last.
#[tauri::command]
pub async fn listen_start(
    app: AppHandle,
    window: WebviewWindow,
    listening: State<'_, Listening>,
    sources: Vec<Source>,
    events: Channel<Value>,
) -> Result<(), String> {
    if sources.is_empty() || sources.len() > 2 || (sources.len() == 2 && sources[0] == sources[1]) {
        return Err("Choose what to listen to.".into());
    }
    let (order, orders) = async_mpsc::unbounded_channel();
    {
        let mut current = listening.0.lock().unwrap();
        if current.as_ref().is_some_and(|(before, _)| !before.is_closed()) {
            return Err("Party is listening already.".into());
        }
        *current = Some((order.clone(), window.label().into()));
    }
    let (sound, sounds) = async_mpsc::channel(MAX_WAITING);
    let (close, closed) = mpsc::channel::<()>();
    let (opened, ready) = tokio::sync::oneshot::channel();
    let chosen = app.state::<Store>().get().microphone;
    let wanted = sources.clone();
    // Streams of Windows belong to the thread that opened them.
    std::thread::spawn(move || {
        #[cfg(debug_assertions)]
        if let Some(recording) = recording() {
            let _ = opened.send(Ok(()));
            return play(&recording, &wanted, &sound, &closed);
        }
        let opening: Result<Vec<(Stream, SharedLine)>, String> = wanted
            .iter()
            .enumerate()
            .map(|(index, source)| open(*source, index as u8, chosen.as_deref(), sound.clone(), order.clone()))
            .collect();
        match opening {
            Ok(open) => {
                let (streams, lines): (Vec<_>, Vec<_>) = open.into_iter().unzip();
                let _ = opened.send(Ok(()));
                keep_until(&closed, &lines);
                drop(streams);
            }
            Err(problem) => drop(opened.send(Err(problem))),
        }
    });
    ready.await.unwrap_or_else(|_| Err("The sound could not be opened.".into()))?;
    let owner = window.label().to_string();
    show_listening(&app, &owner, true);
    let mut talk = Talk { app, sources, events, sounds, kept: VecDeque::new(), orders, devices: Some(close), paused: false };
    tauri::async_runtime::spawn(async move {
        let ended = talk.run().await;
        show_listening(&talk.app, &owner, false);
        let _ = talk.events.send(json!({ "type": "ended", "problem": ended.err() }));
    });
    Ok(())
}

#[tauri::command]
pub fn listen_order(app: AppHandle, listening: State<'_, Listening>, order: Order) {
    if order == Order::Stop {
        listening.end(&app);
    } else {
        listening.order(order);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn shaped(rate: u32, channels: u16, seconds: f64, tone: f64) -> Vec<i16> {
        let mut shaper = Shaper::new(1, rate, channels);
        let count = (f64::from(rate) * seconds) as usize;
        let value = |i: usize| (std::f64::consts::TAU * tone * i as f64 / f64::from(rate)).sin() as f32 * 0.5;
        let sound: Vec<f32> = (0..count).flat_map(|i| std::iter::repeat_n(value(i), channels.into())).collect();
        let mut samples = Vec::new();
        // Windows gives about ten milliseconds at a time.
        for part in sound.chunks(usize::from(channels) * rate as usize / 100) {
            shaper.take(part, |piece| {
                assert_eq!((piece[0], piece.len()), (1, 1 + PIECE * 2));
                samples.extend(piece[1..].as_chunks::<2>().0.iter().map(|two| i16::from_le_bytes(*two)));
            });
        }
        samples
    }

    fn loudness(samples: &[i16]) -> f64 {
        (samples.iter().map(|value| (f64::from(*value) / 32767.0).powi(2)).sum::<f64>() / samples.len() as f64).sqrt()
    }

    #[test]
    fn a_voice_keeps_its_pitch_and_loudness_at_every_rate() {
        for (rate, channels) in [(16_000, 1), (44_100, 2), (48_000, 2), (48_000, 1), (96_000, 2), (8_000, 1)] {
            let samples = shaped(rate, channels, 2.0, 440.0);
            assert!((30_400..=32_000).contains(&samples.len()), "{rate}: {} samples", samples.len());
            let inner = &samples[1_600..];
            assert!((loudness(inner) - 0.5 / 2f64.sqrt()).abs() < 0.01, "{rate}: {}", loudness(inner));
            let crossings = inner.windows(2).filter(|two| two[0] < 0 && two[1] >= 0).count();
            let expected = 440.0 * inner.len() as f64 / f64::from(RATE);
            assert!((crossings as f64 - expected).abs() <= 2.0, "{rate}: {crossings} instead of {expected}");
        }
    }

    #[test]
    fn tones_that_do_not_fit_are_left_out_instead_of_coming_back_wrong() {
        assert!(loudness(&shaped(48_000, 2, 1.0, 11_000.0)[1_600..]) < 0.01);
    }

    fn samples_of(sounds: &mut async_mpsc::Receiver<Vec<u8>>) -> Vec<i16> {
        let mut samples = Vec::new();
        while let Ok(piece) = sounds.try_recv() {
            samples.extend(piece[1..].as_chunks::<2>().0.iter().map(|two| i16::from_le_bytes(*two)));
        }
        samples
    }

    #[test]
    fn a_second_of_silence_follows_sound_that_stops() {
        let (give, mut sounds) = async_mpsc::channel(100);
        let mut line = Line::new(0, 48_000, 2, give);
        let began = std::time::Instant::now();
        let after = |ms: u64| began + Duration::from_millis(ms);
        line.fill(after(5_000));
        assert!(sounds.try_recv().is_err(), "before the first sound there is no sentence to end");

        // 0.25 seconds, so half a message is left when the computer falls silent.
        let tone: Vec<f32> = (0..12_000).flat_map(|i| [(f64::from(i) * 0.05).sin() as f32 * 0.5; 2]).collect();
        line.hear(&tone, began);
        assert_eq!(samples_of(&mut sounds).len(), 2 * PIECE);
        line.fill(after(150));
        assert!(sounds.try_recv().is_err(), "it may only be late");
        line.fill(after(200));
        let end = samples_of(&mut sounds);
        assert_eq!(end.len(), 2 * PIECE);
        assert!(
            loudness(&end[..PIECE / 2 - 20]) > 0.3 && loudness(&end[PIECE / 2 + 20..]) < 0.001,
            "the rest of the sound comes first"
        );

        for ms in (250..20_000).step_by(50) {
            line.fill(after(ms));
        }
        let rest = samples_of(&mut sounds);
        assert!(rest.iter().all(|sample| *sample == 0));
        assert_eq!(
            (2 + 2) * PIECE + rest.len(),
            12 * PIECE,
            "a quarter of a second of sound and one second of silence, in whole messages"
        );
    }

    #[test]
    fn sound_that_goes_on_stays_as_it_is() {
        let (give, mut sounds) = async_mpsc::channel(100);
        let mut line = Line::new(0, RATE, 1, give);
        let began = std::time::Instant::now();
        for step in 0..100 {
            let now = began + Duration::from_millis(step * 10);
            line.hear(&[0.25; 160], now);
            line.fill(now + Duration::from_millis(9));
        }
        assert!(samples_of(&mut sounds)[20..].iter().all(|sample| (8_100..8_300).contains(sample)));
    }

    #[test]
    fn what_is_said_while_it_connects_goes_to_the_server_first() {
        let (sound, mut sounds) = async_mpsc::channel(MAX_WAITING);
        let (order, mut orders) = async_mpsc::unbounded_channel();
        let mut kept = VecDeque::new();
        // Reads everything that is there, and then nothing happens until the connection stands.
        let mut connects = |paused: &mut bool| {
            tauri::async_runtime::block_on(async {
                let waiting = wait_for_end(&mut orders, paused, &mut sounds, &mut kept, 3);
                assert!(tokio::time::timeout(Duration::from_millis(50), waiting).await.is_err(), "it goes on");
            });
        };
        let mut paused = false;
        for piece in 1..=5 {
            sound.try_send(vec![piece]).unwrap();
        }
        connects(&mut paused);
        order.send(Order::Pause).unwrap();
        connects(&mut paused);
        sound.try_send(vec![6]).unwrap();
        connects(&mut paused);
        order.send(Order::Resume).unwrap();
        connects(&mut paused);
        sound.try_send(vec![7]).unwrap();
        let mut next = || tauri::async_runtime::block_on(next_sound(&mut kept, &mut sounds)).unwrap();
        assert_eq!(
            [next(), next(), next(), next()],
            [[3], [4], [5], [7]],
            "the newest, without what came in the pause, and then what follows"
        );
    }

    /// Opens what the computer plays, and throws it away. Left out by default, as a test should not touch the user's sound.
    #[test]
    #[ignore = "opens the speaker of this computer"]
    fn windows_lets_this_program_hear_the_speaker() {
        let (sounds, _) = async_mpsc::channel(1);
        let (orders, _) = async_mpsc::unbounded_channel();
        open(Source::Meeting, 0, None, sounds, orders).map(drop).unwrap();
    }

    #[test]
    fn a_window_cannot_send_a_failure() {
        assert_eq!(serde_json::from_str::<Order>("\"pause\"").unwrap(), Order::Pause);
        assert!(serde_json::from_str::<Order>("{\"fail\":\"x\"}").is_err());
        assert_eq!(serde_json::to_string(&[Source::Microphone, Source::Meeting]).unwrap(), r#"["MICROPHONE","MEETING"]"#);
    }

    #[test]
    fn a_problem_of_the_server_ends_listening_unless_only_the_token_is_old() {
        assert!(refusal(&json!({ "type": "ready" })).is_none());
        assert!(matches!(refusal(&json!({ "type": "problem", "code": "token_expired" })), Some(Refusal::Token)));
        let full = json!({ "type": "problem", "code": "speech_busy", "message": "Later." });
        assert!(matches!(refusal(&full), Some(Refusal::Other(message)) if message == "Later."));
    }
}
