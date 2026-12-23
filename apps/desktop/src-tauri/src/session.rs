//! The session with the server, and every request to it.
//!
//! Tokens never leave this module. The windows know the access token only by a label, such as `session-3`, which is
//! replaced by the token here. So a script that found its way into a window could not copy the session, and the
//! windows need no network access of their own.

use std::collections::HashMap;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use reqwest::header::{HeaderMap, SET_COOKIE};
use reqwest::{Client, Method, Response, redirect};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Emitter, State};
use tokio::sync::oneshot;
use url::{Host, Url};

use crate::settings::Store;
use crate::vault::{Saved, Vault};

const CLIENT: (&str, &str) = ("X-QA-Client", "desktop");
const COOKIE: &str = "qa_desktop_refresh";
const API: &str = "/api/v1/";
/// These answer with tokens or need the cookie, so only this module calls them.
const RESERVED: [&str; 3] = ["/api/v1/auth/login", "/api/v1/auth/refresh", "/api/v1/auth/logout"];
const SENT_HEADERS: [&str; 2] = ["content-type", "accept"];
const SHOWN_HEADERS: [&str; 3] = ["content-type", "retry-after", "x-request-id"];
const UNREACHABLE: &str = "The backend could not be reached. Check that it is running and try again.";

struct Live {
    label: String,
    access: String,
    user: Value,
}

#[derive(Default)]
struct Tokens {
    saved: Option<Saved>,
    live: Option<Live>,
}

pub struct Session {
    http: Client,
    vault: Vault,
    tokens: Mutex<Tokens>,
    /// The server accepts each refresh token once, so only one exchange may run at a time.
    exchange: tokio::sync::Mutex<()>,
    labels: AtomicU64,
    running: Mutex<HashMap<String, oneshot::Sender<()>>>,
}

/// What a window may know about the session.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Auth {
    access_token: String,
    user: Value,
}

#[derive(Default, Serialize)]
pub struct Reply {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    problem: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    status: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    code: Option<String>,
}

/// An answer of the server without anything secret. The body is only there when the server refused.
#[derive(Serialize)]
pub struct Plain {
    status: u16,
    headers: HashMap<String, String>,
    body: String,
}

#[derive(Deserialize)]
pub struct Outgoing {
    id: String,
    method: String,
    url: String,
    /// The label of the access token.
    token: Option<String>,
    headers: HashMap<String, String>,
    body: Option<String>,
}

#[derive(Deserialize)]
struct Issued {
    access_token: String,
    csrf_token: Option<String>,
    user: Value,
}

impl Session {
    pub fn new(vault: Vault, backend: &str) -> Self {
        let http = Client::builder()
            .user_agent(concat!("QuickAssist-Desktop/", env!("CARGO_PKG_VERSION")))
            .connect_timeout(Duration::from_secs(10))
            // A redirect could carry a question to another server.
            .redirect(redirect::Policy::none())
            .build()
            .expect("the TLS library of Windows");
        let saved = vault.read().filter(|saved| saved.backend == backend);
        Self {
            http,
            vault,
            tokens: Mutex::new(Tokens { saved, live: None }),
            exchange: Default::default(),
            labels: AtomicU64::new(1),
            running: Default::default(),
        }
    }

    pub fn auth(&self) -> Option<Auth> {
        let tokens = self.tokens.lock().unwrap();
        tokens.live.as_ref().map(|live| Auth { access_token: live.label.clone(), user: live.user.clone() })
    }

    /// The access token itself, for connections that this program makes. It must not reach a window.
    pub fn access(&self) -> Option<String> {
        self.tokens.lock().unwrap().live.as_ref().map(|live| live.access.clone())
    }

    /// A new access token in place of the current one. Tells the windows, as they keep its label.
    pub async fn renew_access(&self, app: &AppHandle) -> Option<String> {
        let failed = self.auth().map(|auth| auth.access_token);
        let reply = self.renew(failed.as_deref()).await;
        if reply.ok || !self.can_renew() {
            announce(app, self, !reply.ok);
        }
        self.access().filter(|_| reply.ok)
    }

    fn can_renew(&self) -> bool {
        self.tokens.lock().unwrap().saved.is_some()
    }

    fn access_for(&self, label: &str) -> Option<String> {
        let tokens = self.tokens.lock().unwrap();
        tokens.live.as_ref().filter(|live| live.label == label).map(|live| live.access.clone())
    }

    fn forget(&self) {
        *self.tokens.lock().unwrap() = Tokens::default();
        if let Err(error) = self.vault.clear() {
            eprintln!("The stored session could not be removed: {error}");
        }
    }

    /// Keeps new tokens. The refresh token is stored at once, because the server no longer accepts the one before.
    fn keep(&self, backend: &str, refresh: String, issued: Issued) {
        let saved = Saved { backend: backend.into(), refresh, csrf: issued.csrf_token.unwrap_or_default() };
        if let Err(error) = self.vault.write(&saved) {
            // The session then ends with the program, which is safe.
            eprintln!("The session could not be stored: {error}");
        }
        let label = format!("session-{}", self.labels.fetch_add(1, Ordering::Relaxed));
        *self.tokens.lock().unwrap() =
            Tokens { saved: Some(saved), live: Some(Live { label, access: issued.access_token, user: issued.user }) };
    }

    async fn sign_in(&self, backend: &str, credentials: &Value) -> Result<Plain, String> {
        let request = self.http.post(format!("{backend}/api/v1/auth/login")).header(CLIENT.0, CLIENT.1).json(credentials);
        let response = request.timeout(Duration::from_secs(30)).send().await.map_err(|_| UNREACHABLE)?;
        if !response.status().is_success() {
            return Ok(Plain {
                status: response.status().as_u16(),
                headers: shown(response.headers()),
                body: response.text().await.unwrap_or_default(),
            });
        }
        self.accept(backend, response).await?;
        Ok(Plain { status: 200, headers: HashMap::new(), body: String::new() })
    }

    async fn accept(&self, backend: &str, response: Response) -> Result<(), String> {
        let refresh = refresh_cookie(response.headers()).ok_or("The server did not start a session for this application.")?;
        let issued = response.json::<Issued>().await.map_err(|_| "The server did not answer as expected.")?;
        self.keep(backend, refresh, issued);
        Ok(())
    }

    /// Exchanges the refresh token. `failed` is the label the server refused: when another window has already
    /// got a new token, there is nothing left to do.
    async fn renew(&self, failed: Option<&str>) -> Reply {
        let _one_at_a_time = self.exchange.lock().await;
        if self.auth().is_some_and(|auth| Some(auth.access_token.as_str()) != failed) {
            return Reply { ok: true, ..Reply::default() };
        }
        for attempt in 1.. {
            let Some(saved) = self.tokens.lock().unwrap().saved.clone() else {
                return refused(401, "unauthenticated", "Sign in to continue.");
            };
            let request = self.http.post(format!("{}/api/v1/auth/refresh", saved.backend));
            let sent = with_session(request, &saved).timeout(Duration::from_secs(30)).send().await;
            let Ok(response) = sent else { return refused(0, "network", UNREACHABLE) };
            let status = response.status().as_u16();
            if response.status().is_success() {
                return match self.accept(&saved.backend, response).await {
                    Ok(()) => Reply { ok: true, ..Reply::default() },
                    Err(problem) => refused(502, "unknown", &problem),
                };
            }
            let body = response.json::<Value>().await.unwrap_or_default();
            let code = body["error"]["code"].as_str().unwrap_or("http_error");
            if code == "refresh_in_progress" && attempt < 4 {
                tokio::time::sleep(Duration::from_millis(250 * attempt)).await;
                continue;
            }
            if [401, 403, 409].contains(&status) {
                self.forget();
            }
            let problem = body["error"]["message"].as_str().unwrap_or("The backend did not answer as expected.");
            return refused(status, code, problem);
        }
        unreachable!("the loop returns after four attempts")
    }

    async fn sign_out(&self) -> Result<(), String> {
        let (saved, access) = {
            let tokens = self.tokens.lock().unwrap();
            (tokens.saved.clone(), tokens.live.as_ref().map(|live| live.access.clone()))
        };
        let Some(saved) = saved else { return Ok(()) };
        let mut request = with_session(self.http.post(format!("{}/api/v1/auth/logout", saved.backend)), &saved);
        if let Some(access) = access {
            request = request.bearer_auth(access);
        }
        let response = request.timeout(Duration::from_secs(15)).send().await.map_err(|_| UNREACHABLE)?;
        // Refused means there was no session left to end, which is what was asked for.
        match response.status().as_u16() {
            200..300 | 401 | 403 => Ok(()),
            status => Err(format!("The backend did not answer as expected (status {status}).")),
        }
    }

    async fn forward(&self, backend: &str, outgoing: &Outgoing, events: &Channel<InvokeResponseBody>) -> Result<(), String> {
        let url = allowed_url(backend, &outgoing.url)?;
        let method: Method = outgoing.method.parse().map_err(|_| "This request is not allowed.")?;
        let mut request = self.http.request(method, url).header(CLIENT.0, CLIENT.1);
        for (name, value) in &outgoing.headers {
            if SENT_HEADERS.contains(&name.to_ascii_lowercase().as_str()) {
                request = request.header(name, value);
            }
        }
        if let Some(label) = &outgoing.token {
            match self.access_for(label) {
                Some(access) => request = request.bearer_auth(access),
                // An older label. The window asks for a renewal, and gets the current one.
                None => {
                    head(events, 401, HashMap::new())?;
                    return events.send(InvokeResponseBody::Json("null".into())).map_err(|error| error.to_string());
                }
            }
        }
        if let Some(body) = &outgoing.body {
            request = request.body(body.clone());
        }
        let mut response = request.send().await.map_err(|_| UNREACHABLE)?;
        head(events, response.status().as_u16(), shown(response.headers()))?;
        while let Some(piece) = response.chunk().await.map_err(|_| "The connection broke.")? {
            events.send(InvokeResponseBody::Raw(piece.to_vec())).map_err(|error| error.to_string())?;
        }
        // Pieces can still be on their way when the command returns, so the end travels with them.
        events.send(InvokeResponseBody::Json("null".into())).map_err(|error| error.to_string())
    }
}

fn head(events: &Channel<InvokeResponseBody>, status: u16, headers: HashMap<String, String>) -> Result<(), String> {
    let head = json!({ "status": status, "headers": headers }).to_string();
    events.send(InvokeResponseBody::Json(head)).map_err(|error| error.to_string())
}

fn refused(status: u16, code: &str, problem: &str) -> Reply {
    Reply { ok: false, problem: Some(problem.into()), status: Some(status), code: Some(code.into()) }
}

fn with_session(request: reqwest::RequestBuilder, saved: &Saved) -> reqwest::RequestBuilder {
    request.header(CLIENT.0, CLIENT.1).header("X-CSRF-Token", &saved.csrf).header("Cookie", format!("{COOKIE}={}", saved.refresh))
}

fn shown(headers: &HeaderMap) -> HashMap<String, String> {
    let value = |name: &str| headers.get(name)?.to_str().ok().map(str::to_owned);
    SHOWN_HEADERS.iter().filter_map(|name| Some((name.to_string(), value(name)?))).collect()
}

fn refresh_cookie(headers: &HeaderMap) -> Option<String> {
    let cookies = headers.get_all(SET_COOKIE).iter().filter_map(|value| value.to_str().ok());
    let mut pairs = cookies.filter_map(|cookie| cookie.split(';').next()?.split_once('='));
    let (_, value) = pairs.find(|(name, _)| name.trim() == COOKIE)?;
    let value = value.trim().trim_matches('"');
    (!value.is_empty()).then(|| value.to_owned())
}

/// Requests may only go to the interface of the chosen server.
fn allowed_url(backend: &str, url: &str) -> Result<Url, String> {
    let url = Url::parse(url).map_err(|_| "This address is not valid.")?;
    let same = url.origin().ascii_serialization() == backend;
    if !same || !url.path().starts_with(API) || RESERVED.contains(&url.path().trim_end_matches('/')) {
        return Err("This request is not allowed.".into());
    }
    Ok(url)
}

/// Only https, or http on this computer. The window checks the same and explains it better.
fn clean_origin(origin: &str) -> Result<String, String> {
    let url = Url::parse(origin).map_err(|_| "Enter a full address, such as https://assistant.example.com.")?;
    let local = match url.host() {
        Some(Host::Domain(name)) => name == "localhost",
        Some(Host::Ipv4(address)) => address.is_loopback(),
        _ => false,
    };
    if url.scheme() == "https" || (url.scheme() == "http" && local) {
        Ok(url.origin().ascii_serialization())
    } else {
        Err("Use https. Only an address on this computer may use http.".into())
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Loaded {
    backend_url: String,
    can_renew: bool,
}

/// Tells every window who is signed in now. `expired` keeps what the user had typed for after signing in again.
fn announce(app: &AppHandle, session: &Session, expired: bool) {
    let _ = app.emit("session-changed", json!({ "auth": session.auth(), "expired": expired }));
}

#[tauri::command]
pub fn session_load(session: State<'_, Session>, store: State<'_, Store>) -> Loaded {
    Loaded { backend_url: store.get().backend_url, can_renew: session.can_renew() }
}

#[tauri::command]
pub fn session_auth(session: State<'_, Session>) -> Option<Auth> {
    session.auth()
}

/// The user's name or preferences have changed.
#[tauri::command]
pub fn session_set_user(app: AppHandle, session: State<'_, Session>, label: String, user: Value) {
    let mut changed = false;
    if let Some(live) = session.tokens.lock().unwrap().live.as_mut().filter(|live| live.label == label) {
        changed = live.user != user;
        live.user = user;
    }
    if changed {
        announce(&app, &session, false);
    }
}

#[tauri::command]
pub async fn session_sign_in(
    app: AppHandle,
    session: State<'_, Session>,
    store: State<'_, Store>,
    credentials: Value,
) -> Result<Plain, String> {
    let result = session.sign_in(&store.get().backend_url, &credentials).await?;
    if result.status == 200 {
        announce(&app, &session, false);
    }
    Ok(result)
}

#[tauri::command]
pub async fn session_renew(app: AppHandle, session: State<'_, Session>, failed: Option<String>) -> Result<Reply, String> {
    let reply = session.renew(failed.as_deref()).await;
    if reply.ok || !session.can_renew() {
        announce(&app, &session, !reply.ok);
    }
    Ok(reply)
}

#[tauri::command]
pub async fn session_sign_out(session: State<'_, Session>) -> Result<(), String> {
    session.sign_out().await
}

#[tauri::command]
pub fn session_forget(app: AppHandle, session: State<'_, Session>) {
    session.forget();
    announce(&app, &session, false);
}

#[tauri::command]
pub fn session_set_backend(
    app: AppHandle,
    session: State<'_, Session>,
    store: State<'_, Store>,
    origin: String,
) -> Result<(), String> {
    let origin = clean_origin(&origin)?;
    session.forget();
    store.change(json!({ "backendUrl": origin }))?;
    announce(&app, &session, false);
    Ok(())
}

/// Sends one request. The answer arrives through `events`: first its status and headers, then its bytes.
#[tauri::command]
pub async fn http_request(
    session: State<'_, Session>,
    store: State<'_, Store>,
    request: Outgoing,
    events: Channel<InvokeResponseBody>,
) -> Result<(), String> {
    let (stop, stopped) = oneshot::channel();
    session.running.lock().unwrap().insert(request.id.clone(), stop);
    let backend = store.get().backend_url;
    let result = tokio::select! {
        result = session.forward(&backend, &request, &events) => result,
        // Dropping the request closes the connection, which tells the server to stop writing.
        _ = stopped => Err("Stopped.".into()),
    };
    session.running.lock().unwrap().remove(&request.id);
    result
}

#[tauri::command]
pub fn http_abort(session: State<'_, Session>, id: String) {
    if let Some(stop) = session.running.lock().unwrap().remove(&id) {
        let _ = stop.send(());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use std::sync::atomic::AtomicUsize;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[test]
    fn requests_go_to_the_interface_of_the_chosen_server_only() {
        let ok = |url| allowed_url("http://localhost:8200", url).is_ok();
        assert!(ok("http://localhost:8200/api/v1/conversations?limit=30"));
        for url in [
            "http://localhost:8201/api/v1/conversations",
            "https://localhost:8200/api/v1/conversations",
            "http://localhost:8200.example.com/api/v1/x",
            "http://localhost:8200@example.com/api/v1/x",
            "http://localhost:8200/docs",
            "http://localhost:8200/api/v1/../../docs",
            "http://localhost:8200/api/v1/auth/refresh",
            "http://localhost:8200/api/v1/auth/login/",
            "http://localhost:8200/api/v1/x/../auth/refresh",
            "file:///c:/windows/win.ini",
        ] {
            assert!(!ok(url), "{url}");
        }
    }

    #[test]
    fn plain_http_is_for_this_computer_only() {
        assert_eq!(clean_origin("https://a.example/").unwrap(), "https://a.example");
        assert_eq!(clean_origin("http://127.0.0.1:8200").unwrap(), "http://127.0.0.1:8200");
        assert!(clean_origin("http://a.example").is_err());
        assert!(clean_origin("http://localhost.a.example").is_err());
        assert!(clean_origin("file:///c:/x").is_err());
    }

    #[test]
    fn reads_the_refresh_cookie_among_others() {
        let mut headers = HeaderMap::new();
        headers.append(SET_COOKIE, "other=1; Path=/".parse().unwrap());
        assert_eq!(refresh_cookie(&headers), None);
        headers.append(SET_COOKIE, "qa_desktop_refresh=abc.def; HttpOnly; Path=/api/v1/auth".parse().unwrap());
        assert_eq!(refresh_cookie(&headers).as_deref(), Some("abc.def"));
    }

    /// A server that gives every refresh token once.
    async fn server(answer: &'static str) -> (String, Arc<AtomicUsize>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let origin = format!("http://{}", listener.local_addr().unwrap());
        let count = Arc::new(AtomicUsize::new(0));
        let seen = count.clone();
        tokio::spawn(async move {
            while let Ok((mut stream, _)) = listener.accept().await {
                let number = seen.fetch_add(1, Ordering::SeqCst) + 1;
                let mut buffer = [0; 4096];
                let length = stream.read(&mut buffer).await.unwrap();
                let request = String::from_utf8_lossy(&buffer[..length]).to_lowercase();
                assert!(request.contains("x-qa-client: desktop") && request.contains("x-csrf-token: c"));
                let body = if answer.starts_with("200") {
                    format!(r#"{{"access_token":"access-{number}","csrf_token":"c","user":{{"id":1}}}}"#)
                } else {
                    r#"{"error":{"code":"session_expired","message":"Sign in again."}}"#.into()
                };
                let cookie = format!("Set-Cookie: qa_desktop_refresh=r{number}; HttpOnly");
                let text =
                    format!("HTTP/1.1 {answer}\r\n{cookie}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
                tokio::time::sleep(Duration::from_millis(50)).await;
                stream.write_all(text.as_bytes()).await.unwrap();
            }
        });
        (origin, count)
    }

    fn session(name: &str, backend: &str) -> Session {
        let vault = Vault::new(&format!("ai.quickassist.desktop.unit-test-{name}"));
        vault.write(&Saved { backend: backend.into(), refresh: "r0".into(), csrf: "c".into() }).unwrap();
        Session::new(vault, backend)
    }

    #[tokio::test]
    async fn two_windows_share_one_exchange() {
        let (origin, count) = server("200 OK").await;
        let session = session("share", &origin);
        assert!(session.can_renew());
        let (one, two) = tokio::join!(session.renew(None), session.renew(None));
        assert!(one.ok && two.ok);
        assert_eq!(count.load(Ordering::SeqCst), 1);
        assert_eq!(session.auth().unwrap().access_token, "session-1");
        assert_eq!(session.access_for("session-1").as_deref(), Some("access-1"));
        // The next refusal needs a real exchange, and the older label stops working.
        assert!(session.renew(Some("session-1")).await.ok);
        assert_eq!(session.access_for("session-1"), None);
        assert_eq!(session.vault.read().unwrap().refresh, "r2");
        session.forget();
        assert!(session.vault.read().is_none());
    }

    #[tokio::test]
    async fn an_ended_session_is_forgotten_and_an_unreachable_server_is_not() {
        let (origin, _) = server("401 Unauthorized").await;
        let ended = session("ended", &origin);
        let reply = ended.renew(None).await;
        assert_eq!((reply.ok, reply.status, reply.code.as_deref()), (false, Some(401), Some("session_expired")));
        assert!(!ended.can_renew() && ended.vault.read().is_none());

        let away = session("away", "http://127.0.0.1:9");
        assert_eq!(away.renew(None).await.status, Some(0));
        assert!(away.can_renew());
        away.forget();
    }

    #[test]
    fn a_session_is_never_used_with_another_server() {
        let session = session("other", "https://a.example");
        let other = Session::new(Vault::new("ai.quickassist.desktop.unit-test-other"), "https://b.example");
        assert!(session.can_renew() && !other.can_renew());
        session.forget();
    }
}
