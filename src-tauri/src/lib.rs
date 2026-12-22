//! libe desktop app: a thin Tauri 2 shell around a self-hosted libe server.
//!
//! - First start: the bundled page `ui/index.html` asks for the server address, a pairing
//!   code (from an already paired device) and a device name. Rust redeems the code with
//!   `POST {server}/api/pair` (kind `tauri`), stores `{server, token}` in the OS keychain and
//!   navigates the main webview to `{server}/pair/session#token=…`, which swaps the token for
//!   the httpOnly `libe_device` cookie inside the webview's own cookie store.
//! - Later starts (`resume`): the webview keeps the `libe_device` cookie in its persistent
//!   store, so the app opens `{server}/` at once — one navigation, no round trip first — and
//!   checks the token with `GET /api/pair/session` (Bearer) alongside (`watch_start`), only to
//!   notice an unreachable server quickly.
//! - Revoked device / lost cookie: the server redirects the webview to `/pair`; the navigation
//!   guard intercepts that, re-checks the token and either restores the cookie (session
//!   bootstrap) or returns to the pairing screen. Unreachable server → the local page offers
//!   Retry / Change server.
//! - macOS: a menu in the global menu bar (Reload, Change server / Unpair…, Quit, Edit).
//!   Linux/Windows have no menu bar: `shortcuts.js` (injected into every page) handles
//!   Ctrl+R / Ctrl+Q, and Settings → Desktop app offers Change server / Unpair.
//! - Updates (`updates.rs`): background check + download on the chosen track (stable /
//!   nightly). The server's Settings page drives it through the `update_*` commands.
//! - The paired server's pages may call only the `update_*` commands, `app_unpair`, `app_quit`
//!   and `app_reconnect` (a runtime capability for exactly that origin, see
//!   `allow_server_commands`).
//! - A page whose connection died with the network (it stays silent, see `app_reconnect`) asks
//!   the app to check the server on a fresh connection and, if it answers, restart.

mod problem;
#[cfg(target_os = "linux")]
mod rendering;
mod server;
mod store;
mod updates;

use problem::Problem;
use serde::Serialize;
use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use store::Credentials;
use tauri::ipc::CapabilityBuilder;
#[cfg(target_os = "macos")]
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::window::Color;
use tauri::{AppHandle, Manager, RunEvent, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use url::Url;

const MAIN: &str = "main";
/// `--bg` of the web app, so there is no white flash while pages load.
const BACKGROUND: Color = Color(0, 0, 0, 255); // #000000

struct App {
    http: reqwest::Client,
    creds: Mutex<Option<Credentials>>,
    /// Message for the pairing screen ("This device was signed out…").
    notice: Mutex<Option<Problem>>,
    /// Pre-fills the server field after "Change server / Unpair".
    last_server: Mutex<Option<String>>,
    /// Set by "Change server / Unpair": the next pairing form starts in the server field.
    change_server: AtomicBool,
    /// Loop guard for cookie recovery (see `recover`).
    recoveries: Mutex<Vec<Instant>>,
    /// Server origins whose pages may call the commands in `SERVER_COMMANDS`.
    server_origins: Mutex<HashSet<String>>,
    /// Set when the server turned out unreachable: the local page shows "Can't reach your
    /// server" (with Retry) instead of opening libe again.
    offline: Mutex<Option<Problem>>,
    /// Counts the starts (`resume`): a start check that answers late acts only on its own start.
    starts: AtomicU64,
}

impl App {
    fn creds(&self) -> Option<Credentials> {
        self.creds.lock().unwrap().clone()
    }
    fn set_creds(&self, app: &AppHandle, creds: Option<Credentials>) {
        if let Some(c) = &creds {
            allow_server_commands(app, &self.server_origins, &c.server);
            *self.last_server.lock().unwrap() = Some(c.server.clone());
        }
        *self.creds.lock().unwrap() = creds;
    }
    fn set_notice(&self, notice: Problem) {
        *self.notice.lock().unwrap() = Some(notice);
    }
    fn set_offline(&self, error: Problem) {
        *self.offline.lock().unwrap() = Some(error);
    }
}

/// What the paired server's pages may call: the updater (Settings → Desktop app), unpairing
/// (Settings → Desktop app), quitting (Ctrl+Q from `shortcuts.js`) and reconnecting (a page
/// whose connection died, see `app_reconnect`). The pairing commands stay local-only.
const SERVER_COMMANDS: [&str; 7] = [
    "allow-update-state",
    "allow-update-check",
    "allow-update-set-track",
    "allow-update-install",
    "allow-app-unpair",
    "allow-app-quit",
    "allow-app-reconnect",
];

/// Grants the paired server's pages the commands in `SERVER_COMMANDS` — and nothing else.
/// Capabilities can't be removed at runtime; an origin from an earlier pairing keeps the
/// grant until restart, but the navigation guard never loads it again.
fn allow_server_commands(app: &AppHandle, granted: &Mutex<HashSet<String>>, server: &str) {
    let mut granted = granted.lock().unwrap();
    if granted.contains(server) {
        return;
    }
    let capability = SERVER_COMMANDS.iter().fold(
        CapabilityBuilder::new(format!("server-{}", granted.len()))
            .remote(format!("{server}/*"))
            .window(MAIN),
        |capability, permission| capability.permission(*permission),
    );
    match app.add_capability(capability) {
        Ok(()) => {
            granted.insert(server.to_string());
        }
        Err(e) => eprintln!("libe: could not grant {server} access to the app: {e}"),
    }
}

/// What the local page should show.
#[derive(Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
enum Status {
    /// Pairing form.
    Pair {
        server: Option<String>,
        /// English default device name; the page translates it by `platform`.
        name: String,
        platform: &'static str,
        notice: Option<Problem>,
        /// Right after "Change server / Unpair": focus (and select) the server field.
        #[serde(rename = "changeServer")]
        change_server: bool,
    },
    /// Paired: the webview is on its way to the server (the page shows the app skeleton).
    Connecting { server: String },
    /// Paired, but the server can't be reached right now.
    Unreachable { server: String, error: Problem },
}

/// `macos` | `windows` | `linux` (the pairing page's default device name).
fn platform() -> &'static str {
    match std::env::consts::OS {
        "macos" => "macos",
        "windows" => "windows",
        _ => "linux",
    }
}

fn default_device_name() -> String {
    match platform() {
        "macos" => "Mac app",
        "windows" => "Windows app",
        _ => "Linux app",
    }
    .into()
}

fn pair_status(state: &App, notice: Option<Problem>, change_server: bool) -> Status {
    Status::Pair {
        server: state.last_server.lock().unwrap().clone(),
        name: default_device_name(),
        platform: platform(),
        notice,
        change_server,
    }
}

fn main_window(app: &AppHandle) -> Result<WebviewWindow, Problem> {
    app.get_webview_window(MAIN)
        .ok_or_else(|| Problem::internal("main window is gone"))
}

/// The bundled pairing page (`tauri://localhost` on macOS/Linux, `http://tauri.localhost`
/// on Windows).
fn is_local(url: &Url) -> bool {
    url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost")
}

fn local_url() -> Url {
    let base = if cfg!(windows) {
        "http://tauri.localhost/index.html"
    } else {
        "tauri://localhost/index.html"
    };
    Url::parse(base).expect("static URL")
}

/// `{server}/pair/session#token=…&next=…` — the token travels in the fragment, which never
/// reaches the server or its logs; the page exchanges it for the cookie and drops it from
/// the history.
fn session_url(creds: &Credentials, next: &str) -> Result<Url, Problem> {
    let next: String = url::form_urlencoded::byte_serialize(next.as_bytes()).collect();
    Url::parse(&format!(
        "{}/pair/session#token={}&next={}",
        creds.server, creds.token, next
    ))
    .map_err(|e| Problem::internal(e.to_string()))
}

fn open_session(app: &AppHandle, creds: &Credentials, next: &str) -> Result<(), Problem> {
    navigate(app, session_url(creds, next)?)
}

/// `{server}/` — where a start goes. The webview's persistent cookie store still holds the
/// `libe_device` cookie (400 days, renewed by the server), so this is one navigation; without
/// a valid cookie the server redirects to `/pair`, which the navigation guard turns into the
/// session bootstrap (`recover`).
fn app_url(creds: &Credentials) -> Result<Url, Problem> {
    Url::parse(&format!("{}/", creds.server)).map_err(|e| Problem::internal(e.to_string()))
}

fn navigate(app: &AppHandle, url: Url) -> Result<(), Problem> {
    main_window(app)?
        .navigate(url)
        .map_err(|e| Problem::internal(e.to_string()))
}

/// What a start (`resume`) does.
#[derive(Debug, PartialEq)]
enum Start {
    /// Not paired: the pairing form.
    Pair,
    /// The last attempt could not open libe (server unreachable, cookie loop): say so and
    /// offer Retry instead of trying again by itself.
    Offline(Credentials, Problem),
    /// Retry: check the server first, open libe only once it answers.
    CheckThenOpen(Credentials),
    /// A normal start: open libe right away, check the server alongside.
    Open(Credentials),
}

fn plan_start(creds: Option<Credentials>, offline: Option<Problem>, retry: bool) -> Start {
    match (creds, offline) {
        (None, _) => Start::Pair,
        (Some(creds), Some(error)) => Start::Offline(creds, error),
        (Some(creds), None) if retry => Start::CheckThenOpen(creds),
        (Some(creds), None) => Start::Open(creds),
    }
}

/// Back to the bundled pairing page (it calls `resume` on load and shows `notice`).
fn show_local(app: &AppHandle, notice: Option<Problem>) {
    if let Some(n) = notice {
        app.state::<App>().set_notice(n);
    }
    if let Ok(window) = main_window(app) {
        let _ = window.navigate(local_url());
    }
}

fn signed_out() -> Problem {
    Problem::new(
        "signedOut",
        "This device was signed out (revoked on another device). Pair it again with a new code.",
    )
}

// ─── Commands (called by ui/main.js) ─────────────────────────────────────────

/// Start-up: open libe with the stored device, else show the pairing form. `retry` (the
/// "Can't reach your server" page's button) checks the server before leaving the page.
#[tauri::command]
async fn resume(
    app: AppHandle,
    state: State<'_, App>,
    retry: Option<bool>,
) -> Result<Status, Problem> {
    let notice = state.notice.lock().unwrap().take();
    let offline = state.offline.lock().unwrap().take();
    let start = state.starts.fetch_add(1, Ordering::SeqCst) + 1;
    match plan_start(state.creds(), offline, retry.unwrap_or(false)) {
        Start::Pair => Ok(pair_status(
            &state,
            notice,
            state.change_server.swap(false, Ordering::SeqCst),
        )),
        Start::Offline(creds, error) => Ok(Status::Unreachable {
            server: creds.server,
            error,
        }),
        Start::CheckThenOpen(creds) => {
            match server::check(&state.http, &creds.server, &creds.token).await {
                server::Session::Valid => {
                    navigate(&app, app_url(&creds)?)?;
                    Ok(Status::Connecting {
                        server: creds.server,
                    })
                }
                server::Session::SignedOut => {
                    store::clear()?;
                    state.set_creds(&app, None);
                    Ok(pair_status(&state, Some(signed_out()), false))
                }
                server::Session::Unreachable(error) => Ok(Status::Unreachable {
                    server: creds.server,
                    error,
                }),
            }
        }
        Start::Open(creds) => {
            navigate(&app, app_url(&creds)?)?;
            tauri::async_runtime::spawn(watch_start(app.clone(), creds.clone(), start));
            Ok(Status::Connecting {
                server: creds.server,
            })
        }
    }
}

/// The check that runs alongside a start's navigation. Only an unreachable server matters
/// here: the webview would otherwise sit on a blank page (or the network's long timeouts) —
/// the app shows "Can't reach your server" instead. A revoked device needs nothing: the
/// server sends the webview to `/pair` and the navigation guard handles it (`recover`).
async fn watch_start(app: AppHandle, creds: Credentials, start: u64) {
    let state = app.state::<App>();
    let server::Session::Unreachable(error) =
        server::check(&state.http, &creds.server, &creds.token).await
    else {
        return;
    };
    // A later start (Retry) or another pairing owns the window by now.
    if state.starts.load(Ordering::SeqCst) != start || state.creds().as_ref() != Some(&creds) {
        return;
    }
    state.set_offline(error);
    show_local(&app, None);
}

/// Pair with a code from another device, keep the token in the keychain, open libe.
/// `language`: the page's `navigator.languages` (for the server's error messages).
#[tauri::command]
async fn pair(
    app: AppHandle,
    state: State<'_, App>,
    server: String,
    code: String,
    name: String,
    language: Option<String>,
) -> Result<(), Problem> {
    let server = server::normalize_server(&server)?;
    let code = server::normalize_code(&code)?;
    let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
    if name.is_empty() || name.chars().count() > 60 {
        return Err(Problem::new(
            "nameInvalid",
            "Give this device a name (up to 60 characters).",
        ));
    }
    let token = server::pair(&state.http, &server, &code, &name, language.as_deref()).await?;
    let creds = Credentials { server, token };
    if let Err(e) = store::save(&creds) {
        // Without the keychain the token would be lost on restart: undo the pairing.
        server::revoke(&state.http, &creds.server, &creds.token).await;
        return Err(e);
    }
    state.set_creds(&app, Some(creds.clone()));
    open_session(&app, &creds, "/")
}

/// Forget this server: revoke the device there (best effort), clear the keychain entry and
/// the webview's cookies/caches.
#[tauri::command]
async fn unpair(app: AppHandle, state: State<'_, App>) -> Result<Status, Problem> {
    if let Some(creds) = state.creds() {
        server::revoke(&state.http, &creds.server, &creds.token).await;
    }
    store::clear()?;
    state.set_creds(&app, None);
    if let Ok(window) = main_window(&app) {
        let _ = window.clear_all_browsing_data();
    }
    Ok(pair_status(&state, None, true))
}

/// `unpair`, then the pairing page (server pre-filled; a failure shows as its notice).
async fn unpair_to_pairing(app: AppHandle) {
    let notice = unpair(app.clone(), app.state::<App>()).await.err();
    if notice.is_none() {
        // The pairing page asks `resume`, which starts it in the server field.
        app.state::<App>()
            .change_server
            .store(true, Ordering::SeqCst);
    }
    show_local(&app, notice);
}

// ─── App (also called by the server's pages) ─────────────────────────────────

/// Settings → Desktop app → "Change server / Unpair…" (the menu item on macOS). The webview
/// leaves the calling page, so the caller usually never sees the answer.
#[tauri::command]
async fn app_unpair(app: AppHandle) {
    unpair_to_pairing(app).await;
}

/// Ctrl+Q on Linux/Windows (`shortcuts.js`); macOS quits through the menu.
#[tauri::command]
fn app_quit(app: AppHandle) {
    app.exit(0);
}

/// The page's live stream stayed silent even after reopening it: its connection to the server
/// died without closing (the network dropped, the router came back with a new address).
/// WebKitGTK keeps sending every request into such a connection — HTTP/2 puts them all on one —
/// until the kernel gives up on it many minutes later, so tasks and the timer freeze. A page
/// can't open a new connection, and WebKit has no API to drop its connections. If the server
/// answers this app on a fresh connection, the webview's are the broken ones: restart (what
/// the user would do by hand). Otherwise the network is still down: `false`, nothing changes.
///
/// At most one such restart per `RECONNECT_GAP` (the time travels to the new process in
/// `RECONNECTED_AT`): a proxy that buffers the stream would make every page look stuck.
#[tauri::command]
async fn app_reconnect(app: AppHandle, state: State<'_, App>) -> Result<bool, ()> {
    let now = unix_secs();
    let last = std::env::var(RECONNECTED_AT)
        .ok()
        .and_then(|v| v.parse().ok());
    let Some(creds) = state.creds().filter(|_| reconnect_allowed(last, now)) else {
        return Ok(false);
    };
    let http = server::fresh_client(&app.package_info().version);
    match server::check(&http, &creds.server, &creds.token).await {
        server::Session::Unreachable(_) => Ok(false),
        // Signed out: the restart's start takes it to the pairing page.
        server::Session::Valid | server::Session::SignedOut => {
            // The restarted process inherits the environment.
            std::env::set_var(RECONNECTED_AT, now.to_string());
            app.restart()
        }
    }
}

const RECONNECTED_AT: &str = "LIBE_RECONNECTED_AT";
const RECONNECT_GAP: Duration = Duration::from_secs(10 * 60);

fn reconnect_allowed(last: Option<u64>, now: u64) -> bool {
    // A clock that went back must not block it.
    last.map_or(true, |last| {
        now < last || now - last >= RECONNECT_GAP.as_secs()
    })
}

fn unix_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

// ─── Updates (also called by the server's Settings page) ──────────────────────

#[tauri::command]
fn update_state(app: AppHandle) -> updates::UpdateState {
    app.state::<updates::Updates>().state(&app)
}

/// Starts a check (and download); Settings polls `update_state` for the outcome.
#[tauri::command]
fn update_check(app: AppHandle) -> updates::UpdateState {
    updates::check(&app, true);
    app.state::<updates::Updates>().state(&app)
}

#[tauri::command]
fn update_set_track(app: AppHandle, track: updates::Track) -> Result<updates::UpdateState, String> {
    updates::set_track(&app, track)?;
    Ok(app.state::<updates::Updates>().state(&app))
}

/// Installs the downloaded update and restarts into it.
#[tauri::command]
async fn update_install(app: AppHandle) -> Result<(), String> {
    updates::install_and_restart(app).await
}

// ─── Navigation guard ────────────────────────────────────────────────────────

/// Decides every top-level navigation of the main webview.
fn allow_navigation(app: &AppHandle, url: &Url) -> bool {
    if is_local(url) || url.scheme() == "about" {
        return true;
    }
    let Some(creds) = app.state::<App>().creds() else {
        return false; // not paired: only the local page
    };
    if url.origin().ascii_serialization() != creds.server {
        return false; // libe never links elsewhere; don't turn the app into a browser
    }
    if url.path() == "/pair" || url.path() == "/setup" {
        // The server sends devices without a valid cookie here. Find out why, off the
        // main thread, and keep the webview where it is meanwhile.
        let next = url
            .query_pairs()
            .find(|(k, _)| k == "next")
            .map(|(_, v)| v.into_owned())
            .filter(|n| n.starts_with('/') && !n.starts_with("//"))
            .unwrap_or_else(|| "/".into());
        let app = app.clone();
        tauri::async_runtime::spawn(async move { recover(app, creds, next).await });
        return false;
    }
    true
}

/// Valid token → restore the cookie (it expired or was cleared); revoked → pairing screen.
async fn recover(app: AppHandle, creds: Credentials, next: String) {
    let state = app.state::<App>();
    match server::check(&state.http, &creds.server, &creds.token).await {
        server::Session::Valid => {
            let looping = {
                let mut recent = state.recoveries.lock().unwrap();
                recent.retain(|t| t.elapsed() < Duration::from_secs(30));
                recent.push(Instant::now());
                recent.len() > 2
            };
            if looping {
                // Not as a pairing notice: a start would just open libe again (a loop).
                state.set_offline(Problem::new(
                    "cookieLoop",
                    "libe could not keep a session cookie. Check the server's ORIGIN / HTTPS setup.",
                ));
                show_local(&app, None);
            } else if open_session(&app, &creds, &next).is_err() {
                show_local(&app, None);
            }
        }
        server::Session::SignedOut => {
            let _ = store::clear();
            state.set_creds(&app, None);
            show_local(&app, Some(signed_out()));
        }
        server::Session::Unreachable(error) => {
            state.set_offline(error);
            show_local(&app, None);
        }
    }
}

// ─── Menu (macOS only) ───────────────────────────────────────────────────────
//
// macOS shows it in the global menu bar and needs the Edit menu for ⌘C/⌘V/…. Linux and
// Windows would draw it as an extra bar inside the window, so there the shortcuts come from
// `shortcuts.js` and "Change server / Unpair" lives in Settings → Desktop app.

#[cfg(target_os = "macos")]
fn build_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let reload = MenuItem::with_id(app, "reload", "Reload", true, Some("CmdOrCtrl+R"))?;
    let unpair = MenuItem::with_id(app, "unpair", "Change server / Unpair…", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "Quit libe", true, Some("CmdOrCtrl+Q"))?;
    let libe = Submenu::with_items(app, "libe", true, &[&reload, &unpair, &separator, &quit])?;
    let edit = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;
    Menu::with_items(app, &[&libe, &edit])
}

#[cfg(target_os = "macos")]
fn on_menu(app: &AppHandle, id: &str) {
    match id {
        "reload" => {
            if let Ok(window) = main_window(app) {
                let _ = window.reload();
            }
        }
        "quit" => app.exit(0),
        "unpair" => {
            tauri::async_runtime::spawn(unpair_to_pairing(app.clone()));
        }
        _ => {}
    }
}

/// Debug builds on Linux only: the webview accepts the certificate in the PEM file
/// `LIBE_TAURI_TEST_CERT` for 127.0.0.1, so the e2e tests can serve libe over HTTPS (and with
/// it HTTP/2) with a throwaway certificate. Rust's own requests trust it through
/// `SSL_CERT_FILE`. Release builds ignore the variable.
#[cfg(all(target_os = "linux", debug_assertions))]
fn trust_test_certificate(window: &WebviewWindow) {
    let Some(path) = std::env::var_os("LIBE_TAURI_TEST_CERT") else {
        return;
    };
    let _ = window.with_webview(move |webview| {
        use webkit2gtk::{gio, WebContextExt, WebViewExt};
        match (
            webview.inner().context(),
            gio::TlsCertificate::from_file(&path),
        ) {
            (Some(context), Ok(cert)) => context.allow_tls_certificate_for_host(&cert, "127.0.0.1"),
            _ => eprintln!("libe: LIBE_TAURI_TEST_CERT is not a usable certificate"),
        }
    });
}

/// Ctrl+R / Ctrl+Q without a menu (Linux, Windows): runs in every page of the main webview.
#[cfg(not(target_os = "macos"))]
const SHORTCUTS: &str = include_str!("shortcuts.js");

// ─── Entry point ─────────────────────────────────────────────────────────────

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "linux")]
    rendering::apply();
    tauri::Builder::default()
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            resume,
            pair,
            unpair,
            app_unpair,
            app_quit,
            app_reconnect,
            update_state,
            update_check,
            update_set_track,
            update_install
        ])
        .setup(|app| {
            let (creds, notice) = match store::load() {
                Ok(creds) => (creds, None),
                Err(e) => (None, Some(e)),
            };
            let server_origins = Mutex::new(HashSet::new());
            if let Some(c) = &creds {
                allow_server_commands(app.handle(), &server_origins, &c.server);
            }
            app.manage(App {
                http: server::client(&app.package_info().version),
                last_server: Mutex::new(creds.as_ref().map(|c| c.server.clone())),
                change_server: AtomicBool::new(false),
                creds: Mutex::new(creds),
                notice: Mutex::new(notice),
                recoveries: Mutex::new(Vec::new()),
                server_origins,
                offline: Mutex::new(None),
                starts: AtomicU64::new(0),
            });
            updates::init(app.handle());

            #[cfg(target_os = "macos")]
            {
                let handle = app.handle().clone();
                app.set_menu(build_menu(&handle)?)?;
                app.on_menu_event(|app, event| on_menu(app, event.id().as_ref()));
            }

            let guard = app.handle().clone();
            let window = WebviewWindowBuilder::new(app, MAIN, WebviewUrl::App("index.html".into()))
                .title("libe")
                .inner_size(1280.0, 860.0)
                .min_inner_size(380.0, 560.0)
                .background_color(BACKGROUND)
                .on_navigation(move |url| allow_navigation(&guard, url));
            #[cfg(not(target_os = "macos"))]
            let window = window.initialization_script(SHORTCUTS);
            // Tauri's file drop handler swallows HTML5 drag events in WebView2, which breaks
            // dragging tasks on the plan board. libe takes no file drops, so turn it off.
            #[cfg(windows)]
            let window = window.disable_drag_drop_handler();
            let window = window.build()?;
            #[cfg(all(target_os = "linux", debug_assertions))]
            trust_test_certificate(&window);
            #[cfg(not(all(target_os = "linux", debug_assertions)))]
            let _ = window;
            Ok(())
        })
        .build(updates::context())
        .expect("error while building libe")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                updates::install_on_exit(app);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn creds() -> Credentials {
        Credentials {
            server: "https://libe.example.com".into(),
            token: "t".repeat(43),
        }
    }

    #[test]
    fn a_paired_start_opens_libe_without_waiting() {
        assert_eq!(plan_start(Some(creds()), None, false), Start::Open(creds()));
        assert_eq!(plan_start(None, None, false), Start::Pair);
        assert_eq!(
            plan_start(None, Some(Problem::new("timeout", "x")), true),
            Start::Pair
        );
    }

    #[test]
    fn after_an_unreachable_server_the_page_says_so_and_retry_checks_first() {
        let error = Problem::new("unreachable", "Can't reach it");
        assert_eq!(
            plan_start(Some(creds()), Some(error.clone()), false),
            Start::Offline(creds(), error.clone())
        );
        // The offline state wins over Retry once (it was just set by the failed attempt).
        assert_eq!(
            plan_start(Some(creds()), Some(error.clone()), true),
            Start::Offline(creds(), error)
        );
        assert_eq!(
            plan_start(Some(creds()), None, true),
            Start::CheckThenOpen(creds())
        );
    }

    #[test]
    fn a_reconnect_restarts_at_most_once_in_ten_minutes() {
        assert!(reconnect_allowed(None, 1_000));
        assert!(!reconnect_allowed(Some(1_000), 1_000 + 599));
        assert!(reconnect_allowed(Some(1_000), 1_000 + 600));
        assert!(reconnect_allowed(Some(5_000), 1_000));
    }

    #[test]
    fn urls_keep_the_token_out_of_the_app_url() {
        assert_eq!(
            app_url(&creds()).unwrap().as_str(),
            "https://libe.example.com/"
        );
        let session = session_url(&creds(), "/plan?week=2026-W49").unwrap();
        assert_eq!(session.path(), "/pair/session");
        assert_eq!(session.query(), None);
        assert!(session.fragment().unwrap().starts_with("token=ttt"));
        assert!(session
            .fragment()
            .unwrap()
            .ends_with("next=%2Fplan%3Fweek%3D2026-W49"));
    }
}
