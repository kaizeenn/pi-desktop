mod browser;
#[cfg_attr(windows, path = "crash/windows.rs")]
mod crash;
mod files;
#[cfg(target_os = "linux")]
mod graphics;
mod custom;
mod env;
mod library;
#[cfg_attr(target_os = "linux", path = "os/linux.rs")]
#[cfg_attr(windows, path = "os/windows.rs")]
mod os;
mod permission;
mod pi;
mod sessions;
#[cfg_attr(windows, path = "terminal/windows.rs")]
mod terminal;

use base64::Engine;
use env::{shown, slashed, Env};
use permission::{Mode, Rules, Verdict};
use pi::{Event, Pi};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sessions::Session;
use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, RunEvent, State};
use tauri_plugin_dialog::DialogExt;
use terminal::Terminal;

type Result<T> = std::result::Result<T, String>;

const INSTALL_HINT: &str = "pi belum terpasang. Jalankan: npm install -g @earendil-works/pi-coding-agent";

/// Hanya perintah ini yang boleh dikirim dari tampilan ke pi.
const COMMANDS: &[&str] = &[
    "prompt", "abort", "clear_queue", "get_state", "get_messages", "set_model",
    "get_available_models", "set_thinking_level", "get_available_thinking_levels", "compact",
    "get_session_stats", "set_session_name", "get_commands",
];

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
struct Project {
    name: String,
    path: String,
}

#[derive(Serialize, Deserialize, Default, Clone)]
#[serde(default)]
struct Settings {
    /// Preferensi tampilan; isinya hanya dipahami oleh tampilan.
    prefs: Value,
    projects: Vec<Project>,
    #[serde(flatten)]
    rules: Rules,
    tabs: Vec<Tab>,
    active: usize,
    /// Urutan tab yang tampil berdampingan; kosong bila layar tidak dibagi.
    panes: Vec<usize>,
    /// Pengaturan v0.1, hanya dibaca untuk dipindahkan.
    #[serde(skip_serializing)]
    recents: Vec<String>,
    #[serde(skip_serializing)]
    approval: Option<Mode>,
}

impl Settings {
    fn load(text: Option<String>) -> Self {
        let mut settings: Settings = text.and_then(|text| serde_json::from_str(&text).ok()).unwrap_or_default();
        for path in std::mem::take(&mut settings.recents) {
            settings.add_project(None, path);
        }
        if let Some(mode) = settings.approval.take() {
            settings.rules.mode = mode;
        }
        settings.tabs.retain(|tab| Path::new(&tab.cwd).is_dir());
        settings
    }

    fn add_project(&mut self, name: Option<String>, path: String) {
        if !self.projects.iter().any(|p| p.path == path) {
            let folder = Path::new(&path).file_name().map(|n| n.to_string_lossy().into_owned());
            let name = name.filter(|n| !n.trim().is_empty()).or(folder).unwrap_or_else(|| path.clone());
            self.projects.push(Project { name, path });
        }
    }
}

/// Tab yang dibuka kembali saat aplikasi dijalankan lagi.
#[derive(Serialize, Deserialize, Clone)]
struct Tab {
    cwd: String,
    session: Option<String>,
    #[serde(default)]
    draft: String,
}

struct App {
    env: Env,
    config: PathBuf,
    data: PathBuf,
    settings: Mutex<Settings>,
    /// Satu proses pi per tab.
    pis: Mutex<HashMap<String, Arc<Pi>>>,
    /// Buka/tutup proses satu per satu supaya tidak saling mendahului.
    switching: tokio::sync::Mutex<()>,
    login: Mutex<Option<(Child, ChildStdin)>>,
    sessions: Mutex<sessions::Cache>,
    terminals: Mutex<HashMap<String, Terminal>>,
    access: browser::Access,
    /// Yang perlu diceritakan ke pengguna sekali saat tampilan dimuat: jalur catatan crash, atau kosong bila hanya tampilannya yang pulih.
    crashed: Mutex<Option<PathBuf>>,
}

impl App {
    fn save(&self) -> Result<()> {
        let text = serde_json::to_string_pretty(&*self.settings.lock().unwrap()).unwrap();
        std::fs::write(&self.config, text).map_err(|e| format!("Gagal menyimpan pengaturan: {e}"))
    }

    fn pi(&self, tab: &str) -> Result<Arc<Pi>> {
        self.pis.lock().unwrap().get(tab).cloned().ok_or_else(|| "pi tidak sedang berjalan".into())
    }

    async fn stop(&self, tab: &str) -> Result<()> {
        let old = self.pis.lock().unwrap().remove(tab);
        match old {
            Some(old) => blocking(move || old.stop()).await,
            None => Ok(()),
        }
    }

    fn agent(&self, name: &str) -> Result<PathBuf> {
        Ok(env::agent_dir(&self.env)?.join(name))
    }

    /// Perintah `pi ...` sekali jalan, di luar proyek mana pun.
    fn pi_command(&self, args: &[&str]) -> Result<Command> {
        let mut command = env::pi(&self.env).ok_or(INSTALL_HINT)?;
        command.args(args).current_dir(&self.data);
        Ok(command)
    }

    /// Perintah `node pi-helper.mjs` untuk pi yang terpasang.
    fn helper(&self, args: &[&str]) -> Result<Command> {
        let program = env::find_program(&self.env, "pi").ok_or(INSTALL_HINT)?;
        let root = env::pi_package_dir(&program)
            .ok_or("Fitur ini butuh pi yang dipasang lewat npm.")?;
        let node = env::find_program(&self.env, "node").ok_or("Node.js tidak ditemukan di PATH")?;
        let mut command = env::command(node, &self.env);
        command.arg(self.data.join("pi-helper.mjs")).arg(root).args(args);
        Ok(command)
    }
}

fn on_pi_event(handle: &AppHandle, tab: &str, source: &Arc<Pi>, event: Event) {
    let app = handle.state::<App>();
    let record = match event {
        Event::Exit(message) => {
            let mut pis = app.pis.lock().unwrap();
            if !pis.get(tab).is_some_and(|pi| Arc::ptr_eq(pi, source)) {
                return;
            }
            pis.remove(tab);
            json!({ "type": "gui_exit", "message": message })
        }
        Event::Record(record) if is_approval(&record) => {
            let mut call: Value = record["placeholder"]
                .as_str()
                .and_then(|text| serde_json::from_str(text).ok())
                .unwrap_or_else(|| json!({}));
            if call["toolName"] == "browser" {
                // Butuh melihat halaman dulu, jadi tidak bisa dijawab langsung di sini.
                let (handle, tab, source) = (handle.clone(), tab.to_string(), source.clone());
                tauri::async_runtime::spawn(async move {
                    let (verdict, about) = browser::judge(&handle, call["toolCallId"].as_str().unwrap_or(""), &call["input"]).await;
                    call["about"] = about;
                    answer_approval(&handle, &tab, &source, call, &record["id"], verdict);
                });
                return;
            }
            let tool = call["toolName"].as_str().unwrap_or("");
            let verdict = app.settings.lock().unwrap().rules.tool(tool, &call["input"]);
            return answer_approval(handle, tab, source, call, &record["id"], verdict);
        }
        Event::Record(record) if record["type"] == "extension_ui_request" && record["title"] == "pi-gui:browser" => {
            let request: Value = record["placeholder"].as_str().and_then(|text| serde_json::from_str(text).ok()).unwrap_or_default();
            let (handle, tab, source) = (handle.clone(), tab.to_string(), source.clone());
            tauri::async_runtime::spawn(async move {
                let reply = browser::run(&handle, &tab, &request).await.to_string();
                let _ = source.write(&json!({ "type": "extension_ui_response", "id": record["id"], "value": reply }));
            });
            return;
        }
        Event::Record(record) => record,
    };
    let _ = handle.emit("pi-record", json!({ "tab": tab, "record": record }));
}

/// Jawab pi bila aturannya sudah jelas; selain itu tampilkan pertanyaannya.
fn answer_approval(handle: &AppHandle, tab: &str, source: &Arc<Pi>, mut call: Value, id: &Value, verdict: Verdict) {
    let answer = match verdict {
        Verdict::Query | Verdict::Empty => None,
        Verdict::Denied => Some("rule"),
        Verdict::Allowed | Verdict::Edits | Verdict::Auto => Some("allow"),
    };
    call["verdict"] = json!(verdict);
    if let Some(answer) = answer {
        let _ = source.write(&json!({ "type": "extension_ui_response", "id": id, "value": answer }));
        call["type"] = json!("gui_decision");
    } else {
        call["type"] = json!("gui_approval");
        call["id"] = id.clone();
    }
    let _ = handle.emit("pi-record", json!({ "tab": tab, "record": call }));
}

fn is_approval(record: &Value) -> bool {
    record["type"] == "extension_ui_request" && record["title"] == "pi-gui:approve"
}

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> Result<T> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|e| e.to_string())
}

#[tauri::command]
fn info(app: State<App>) -> Value {
    let mut info = serde_json::to_value(&*app.settings.lock().unwrap()).unwrap();
    info["piFound"] = json!(env::find_program(&app.env, "pi").is_some());
    info["userName"] = json!(env::user_name(&app.env));
    info["crashed"] = json!(app.crashed.lock().unwrap().take().map(|path| shown(&path)));
    info["software"] = json!(os::software());
    info["home"] = json!(app.env.get("HOME").cloned().map(slashed));
    info
}

#[tauri::command]
async fn choose_folder(handle: AppHandle) -> Result<Option<String>> {
    blocking(move || {
        let picked = handle.dialog().file().blocking_pick_folder()?;
        Some(shown(&picked.into_path().ok()?))
    })
    .await
}

/// Jalankan pi untuk sebuah tab; proses lama di tab yang sama diganti.
#[tauri::command]
async fn open_tab(handle: AppHandle, tab: String, cwd: String, session: Option<String>) -> Result<()> {
    let app = handle.state::<App>();
    let real = dunce::canonicalize(&cwd).ok().filter(|p| p.is_dir()).ok_or(format!("Folder tidak ditemukan: {cwd}"))?;
    let mut program = env::pi(&app.env).ok_or(INSTALL_HINT)?;
    // Pilihan "Cara kerja Pi", dibaca approval-gate.js.
    program.env("PI_DESKTOP_SETTINGS", &app.config);
    let pi = {
        let _guard = app.switching.lock().await;
        app.stop(&tab).await?;
        let (events, id) = (handle.clone(), tab.clone());
        let pi = Pi::spawn(
            program,
            &app.data.join("approval-gate.js"),
            &real,
            session.as_deref().filter(|file| Path::new(file).is_file()),
            move |source, event| on_pi_event(&events, &id, source, event),
        )?;
        app.pis.lock().unwrap().insert(tab, pi.clone());
        pi
    };
    pi.request(json!({ "type": "get_state" })).await.map(|_| ())
}

#[tauri::command]
async fn close_tab(app: State<'_, App>, tab: String) -> Result<()> {
    let _guard = app.switching.lock().await;
    app.stop(&tab).await
}

#[tauri::command]
fn save_tabs(app: State<App>, tabs: Vec<Tab>, active: usize, panes: Vec<usize>) -> Result<()> {
    {
        let mut settings = app.settings.lock().unwrap();
        settings.tabs = tabs;
        settings.active = active;
        settings.panes = panes;
    }
    app.save()
}

#[tauri::command]
async fn command(app: State<'_, App>, tab: String, command: Value) -> Result<Value> {
    let kind = command["type"].as_str().unwrap_or("");
    if !COMMANDS.contains(&kind) {
        return Err(format!("Perintah tidak diizinkan: {kind}"));
    }
    let pi = app.pi(&tab)?;
    pi.request(command).await
}

#[tauri::command]
fn respond_ui(app: State<App>, tab: String, mut response: Value) -> Result<()> {
    response["type"] = json!("extension_ui_response");
    app.pi(&tab)?.write(&response)
}

#[tauri::command]
fn save_prefs(app: State<App>, prefs: Value) -> Result<()> {
    app.settings.lock().unwrap().prefs = prefs;
    app.save()
}

#[tauri::command]
fn save_rules(app: State<App>, rules: Rules) -> Result<()> {
    app.settings.lock().unwrap().rules = rules;
    app.save()
}

/// Hanya membandingkan teks; tidak menjalankan apa pun.
#[tauri::command]
fn preview_rule(app: State<App>, text: String) -> Verdict {
    app.settings.lock().unwrap().rules.command(&text)
}

#[tauri::command]
fn add_project(app: State<App>, name: Option<String>, path: String) -> Result<Vec<Project>> {
    let home = app.env.get("HOME").cloned().unwrap_or_default();
    let real = dunce::canonicalize(env::expand(path.trim(), &home))
        .ok()
        .filter(|p| p.is_dir())
        .ok_or(format!("Folder tidak ditemukan: {path}"))?;
    let projects = {
        let mut settings = app.settings.lock().unwrap();
        settings.add_project(name, shown(&real));
        settings.projects.clone()
    };
    app.save()?;
    Ok(projects)
}

/// Hanya menghapus dari daftar; isi folder tidak disentuh.
#[tauri::command]
fn remove_project(app: State<App>, path: String) -> Result<Vec<Project>> {
    let projects = {
        let mut settings = app.settings.lock().unwrap();
        settings.projects.retain(|p| p.path != path);
        settings.projects.clone()
    };
    app.save()?;
    Ok(projects)
}

/// Cabang Git yang sedang aktif, atau potongan commit bila HEAD lepas.
#[tauri::command]
async fn git_branch(app: State<'_, App>, cwd: String) -> Result<Option<String>> {
    let env = app.env.clone();
    blocking(move || {
        let git = |args: &[&str]| {
            let output = env::command("git", &env).arg("-C").arg(&cwd).args(args).output().ok()?;
            let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
            (output.status.success() && !text.is_empty()).then_some(text)
        };
        git(&["symbolic-ref", "--short", "HEAD"]).or_else(|| git(&["rev-parse", "--short", "HEAD"]))
    })
    .await
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
enum Attachment {
    #[serde(rename_all = "camelCase")]
    Image { name: String, mime_type: String, data: String },
    File { name: String, path: String },
}

/// Gambar dikirim isinya; berkas lain cukup jalurnya supaya pi membacanya sendiri.
#[tauri::command]
async fn choose_files(handle: AppHandle) -> Result<Vec<Attachment>> {
    blocking(move || {
        let picked = handle.dialog().file().blocking_pick_files().unwrap_or_default();
        picked.into_iter().filter_map(|file| file.into_path().ok()).filter_map(|p| attachment(&p)).collect()
    })
    .await
}

/// Berkas atau folder yang dilepas ke jendela.
#[tauri::command]
async fn attach_paths(paths: Vec<PathBuf>) -> Result<Vec<Attachment>> {
    blocking(move || paths.iter().filter_map(|path| attachment(path)).collect()).await
}

fn attachment(path: &Path) -> Option<Attachment> {
    let name = path.file_name()?.to_string_lossy().into_owned();
    let mime = match path.extension().unwrap_or_default().to_string_lossy().to_lowercase().as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        _ => "",
    };
    if mime.is_empty() || path.is_dir() {
        return Some(Attachment::File { name, path: shown(path) });
    }
    let data = base64::engine::general_purpose::STANDARD.encode(std::fs::read(path).ok()?);
    Some(Attachment::Image { name, mime_type: mime.into(), data })
}

/// Buka shell pengguna. Keluarannya lewat event `terminal`, akhirnya lewat `terminal-exit`.
#[tauri::command]
async fn open_terminal(handle: AppHandle, app: State<'_, App>, id: String, cwd: String, cols: u16, rows: u16) -> Result<()> {
    let (output, exit) = (handle.clone(), handle.clone());
    let (name, ended) = (id.clone(), id.clone());
    // Kunci dipegang sampai terdaftar, supaya shell yang langsung selesai tidak tertinggal di daftar.
    let mut terminals = app.terminals.lock().unwrap();
    let terminal = Terminal::open(
        Path::new(&cwd),
        (cols, rows),
        &app.env,
        move |text, size| drop(output.emit("terminal", json!({ "id": name, "text": text, "size": size }))),
        move |code| {
            let old = exit.state::<App>().terminals.lock().unwrap().remove(&ended);
            drop(old);
            let _ = exit.emit("terminal-exit", json!({ "id": ended, "code": code }));
        },
    )?;
    terminals.insert(id, terminal);
    Ok(())
}

#[tauri::command]
fn write_terminal(app: State<App>, id: String, text: String) {
    if let Some(terminal) = app.terminals.lock().unwrap().get(&id) {
        terminal.write(text);
    }
}

#[tauri::command]
fn resize_terminal(app: State<App>, id: String, cols: u16, rows: u16) {
    if let Some(terminal) = app.terminals.lock().unwrap().get(&id) {
        terminal.resize(cols, rows);
    }
}

#[tauri::command]
fn drawn_terminal(app: State<App>, id: String, size: usize) {
    if let Some(terminal) = app.terminals.lock().unwrap().get(&id) {
        terminal.drawn(size);
    }
}

#[tauri::command]
fn close_terminal(app: State<App>, id: String) {
    let old = app.terminals.lock().unwrap().remove(&id);
    drop(old);
}

#[tauri::command]
async fn list_sessions(handle: AppHandle) -> Result<Vec<Session>> {
    let root = env::session_dir(&handle.state::<App>().env)?;
    blocking(move || sessions::list(&root, &mut handle.state::<App>().sessions.lock().unwrap())).await
}

#[tauri::command]
async fn search_sessions(app: State<'_, App>, query: String) -> Result<Vec<String>> {
    let root = env::session_dir(&app.env)?;
    blocking(move || sessions::search(&root, &query)).await
}

#[tauri::command]
async fn delete_sessions(handle: AppHandle, paths: Vec<String>) -> Result<()> {
    let env = handle.state::<App>().env.clone();
    let known = list_sessions(handle).await?;
    if paths.iter().any(|path| !known.iter().any(|s| s.path == *path)) {
        return Err("Percakapan tidak ditemukan".into());
    }
    blocking(move || os::trash(&env, paths.into_iter().map(PathBuf::from).collect())).await?
}

/// Untuk percakapan yang tidak sedang dibuka; yang terbuka diganti lewat prosesnya.
#[tauri::command]
async fn rename_session(app: State<'_, App>, path: String, name: String) -> Result<()> {
    if !Path::new(&path).is_file() {
        return Err("Percakapan tidak ditemukan".into());
    }
    run_quiet(app.helper(&["rename", &path, &name])?).await.map(|_| ())
}

#[tauri::command]
async fn export_sessions(handle: AppHandle) -> Result<Option<String>> {
    let sessions = list_sessions(handle.clone()).await?;
    blocking(move || {
        let Some(path) = handle
            .dialog()
            .file()
            .set_file_name("pi-percakapan.json")
            .blocking_save_file()
            .and_then(|file| file.into_path().ok())
        else {
            return Ok(None);
        };
        let text = serde_json::to_string_pretty(&sessions::export(&sessions)).unwrap();
        std::fs::write(&path, text).map_err(|e| format!("Gagal menulis {}: {e}", path.display()))?;
        Ok(Some(shown(&path)))
    })
    .await?
}

#[tauri::command]
fn session_folder(app: State<App>) -> Result<PathBuf> {
    env::session_dir(&app.env)
}

#[tauri::command]
async fn usage(app: State<'_, App>, since: u64) -> Result<Vec<sessions::Usage>> {
    let root = env::session_dir(&app.env)?;
    blocking(move || sessions::usage(&root, since)).await
}

/// `None` = instruksi untuk semua proyek; selain itu harus folder yang terdaftar.
fn instruction_dir(app: &App, project: Option<String>) -> Result<PathBuf> {
    match project {
        None => env::agent_dir(&app.env),
        Some(path) if app.settings.lock().unwrap().projects.iter().any(|p| p.path == path) => Ok(path.into()),
        Some(path) => Err(format!("Folder tidak ditemukan: {path}")),
    }
}

#[tauri::command]
fn instructions(app: State<App>, project: Option<String>) -> Result<library::Instructions> {
    library::instructions(&instruction_dir(&app, project)?)
}

#[tauri::command]
fn save_instructions(app: State<App>, project: Option<String>, before: String, text: String) -> Result<()> {
    library::save_instructions(&instruction_dir(&app, project)?, &before, &text)
}

#[tauri::command]
fn prompts(app: State<App>) -> Result<Vec<library::Prompt>> {
    Ok(library::prompts(&app.agent("prompts")?))
}

#[tauri::command]
fn save_prompt(app: State<App>, original: Option<String>, name: String, text: String) -> Result<()> {
    library::save_prompt(&app.agent("prompts")?, original.as_deref(), &name, &text)
}

#[tauri::command]
async fn delete_prompt(app: State<'_, App>, name: String) -> Result<()> {
    let path = library::prompt_path(&app.agent("prompts")?, &name)?;
    let env = app.env.clone();
    blocking(move || os::trash(&env, vec![path])).await?
}

/// Extension, skill, dan paket milik pengguna, dibaca lewat pustaka pi sendiri.
#[tauri::command]
async fn resources(app: State<'_, App>) -> Result<Value> {
    helper_json(&app, &["resources"]).await
}

#[tauri::command]
async fn toggle_resource(app: State<'_, App>, path: String, on: bool) -> Result<()> {
    run_quiet(app.helper(&["toggle", &path, if on { "on" } else { "off" }])?).await.map(|_| ())
}

#[tauri::command]
async fn install_package(app: State<'_, App>, source: String) -> Result<()> {
    let source = source.trim();
    if source.is_empty() || source.starts_with('-') {
        return Err("Isi sumber paket, misalnya npm:nama-paket.".into());
    }
    run_quiet(app.pi_command(&["install", source])?).await.map(|_| ())
}

#[tauri::command]
async fn remove_package(app: State<'_, App>, source: String) -> Result<()> {
    run_quiet(app.pi_command(&["remove", &source])?).await.map(|_| ())
}

#[tauri::command]
fn mcp_servers(app: State<App>) -> Result<Vec<library::Server>> {
    library::servers(&app.agent("mcp.json")?)
}

/// Sambungkan ke semua server aktif dan laporkan keadaannya, sama seperti `pi mcp list`.
#[tauri::command]
async fn mcp_status(app: State<'_, App>) -> Result<Value> {
    let mut command = app.pi_command(&["mcp", "list", "--json"])?;
    // Kode keluar 1 berarti ada server yang gagal, laporannya tetap ada di stdout.
    let output = blocking(move || command.stdin(Stdio::null()).output()).await?.map_err(|e| e.to_string())?;
    let mut report: Value = serde_json::from_slice(&output.stdout)
        .map_err(|_| String::from_utf8_lossy(&output.stderr).trim().to_string())?;
    Ok(report["servers"].take())
}

/// `target` berupa URL http(s) atau baris perintah untuk server lokal.
#[tauri::command]
async fn mcp_add(app: State<'_, App>, name: String, target: String, token_env: String) -> Result<()> {
    if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err("Nama server hanya boleh berisi huruf, angka, - dan _.".into());
    }
    if library::servers(&app.agent("mcp.json")?)?.iter().any(|s| s.name == name) {
        return Err("Nama server ini sudah dipakai.".into());
    }
    let mut args = vec!["mcp", "add", &name];
    let words;
    if target.starts_with("http://") || target.starts_with("https://") {
        args.extend(["--url", &target]);
        if !token_env.is_empty() {
            args.extend(["--bearer-token-env-var", &token_env]);
        }
    } else {
        words = shlex::split(&target).filter(|w| !w.is_empty()).ok_or("Isi URL atau perintah server.")?;
        args.push("--");
        args.extend(words.iter().map(String::as_str));
    }
    run_quiet(app.pi_command(&args)?).await.map(|_| ())
}

#[tauri::command]
async fn mcp_remove(app: State<'_, App>, name: String) -> Result<()> {
    run_quiet(app.pi_command(&["mcp", "remove", &name])?).await.map(|_| ())
}

#[tauri::command]
fn mcp_enable(app: State<App>, name: String, enabled: bool) -> Result<()> {
    library::enable_server(&app.agent("mcp.json")?, &name, enabled)
}

/// Buka halaman login server di browser dan tunggu sampai selesai.
#[tauri::command]
async fn mcp_login(app: State<'_, App>, name: String) -> Result<()> {
    run_quiet(app.pi_command(&["mcp", "login", &name])?).await.map(|_| ())
}

/// Folder yang boleh memuat `.pi/` miliknya sendiri, dari trust.json milik pi.
#[tauri::command]
fn trusted_folders(app: State<App>) -> Result<Vec<String>> {
    let store = custom::load_object(&app.agent("trust.json")?)?;
    Ok(store.as_object().unwrap().iter().filter(|(_, on)| **on == true).map(|(path, _)| slashed(path.clone())).collect())
}

#[tauri::command]
async fn trust_folder(app: State<'_, App>, path: String, on: bool) -> Result<()> {
    let folder = env::expand(path.trim(), app.env.get("HOME").map(String::as_str).unwrap_or(""));
    if on && !(folder.is_absolute() && folder.is_dir()) {
        return Err(format!("Folder tidak ditemukan: {path}"));
    }
    run_quiet(app.helper(&["trust", &folder.to_string_lossy(), if on { "on" } else { "off" }])?).await.map(|_| ())
}

/// Model dan tingkat berpikir bawaan pi, dipakai oleh setiap tab baru.
#[tauri::command]
async fn defaults(app: State<'_, App>) -> Result<Value> {
    helper_json(&app, &["defaults"]).await
}

#[tauri::command]
async fn set_default_model(app: State<'_, App>, provider: String, model: String) -> Result<()> {
    run_quiet(app.helper(&["default-model", &provider, &model])?).await.map(|_| ())
}

#[tauri::command]
async fn set_default_level(app: State<'_, App>, level: String) -> Result<()> {
    run_quiet(app.helper(&["default-level", &level])?).await.map(|_| ())
}

#[tauri::command]
async fn pi_version(app: State<'_, App>) -> Result<String> {
    let output = run_quiet(app.pi_command(&["--version"])?).await?;
    Ok(String::from_utf8_lossy(&output).trim().to_string())
}

#[tauri::command]
async fn latest_pi_version() -> Result<String> {
    blocking(|| {
        let agent: ureq::Agent = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(12))).build().into();
        let mut reply = agent
            .get("https://registry.npmjs.org/@earendil-works/pi-coding-agent/latest")
            .call()
            .map_err(|e| format!("Gagal memeriksa versi terbaru: {e}"))?;
        let text = reply.body_mut().read_to_string().map_err(|e| e.to_string())?;
        let package: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
        Ok(package["version"].as_str().unwrap_or("").to_string())
    })
    .await?
}

#[tauri::command]
async fn update_pi(app: State<'_, App>) -> Result<()> {
    run_quiet(app.pi_command(&["update"])?).await.map(|_| ())
}

/// Pemberitahuan desktop, tampil walau jendela tidak sedang dilihat.
#[tauri::command]
async fn notify(title: String, body: String) -> Result<()> {
    blocking(move || os::notify(&title, &body))
    .await?
}

#[tauri::command]
fn open_url(app: State<App>, url: String) -> Result<()> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("Hanya tautan http(s) yang bisa dibuka".into());
    }
    os::open(&url, &app.env).map_err(|e| format!("Gagal membuka browser: {e}"))
}

/// Jalankan sampai selesai; bila gagal kembalikan pesan dari stderr atau stdout.
async fn run_quiet(mut command: Command) -> Result<Vec<u8>> {
    let output = blocking(move || command.stdin(Stdio::null()).output()).await?.map_err(|e| e.to_string())?;
    if output.status.success() {
        return Ok(output.stdout);
    }
    let text = [&output.stderr, &output.stdout].map(|bytes| String::from_utf8_lossy(bytes).trim().to_string());
    Err(text.into_iter().find(|t| !t.is_empty()).unwrap_or_else(|| "Perintah gagal".into()))
}

async fn helper_json(app: &App, args: &[&str]) -> Result<Value> {
    serde_json::from_slice(&run_quiet(app.helper(args)?).await?).map_err(|e| e.to_string())
}

#[tauri::command]
async fn providers(app: State<'_, App>) -> Result<Value> {
    Ok(helper_json(&app, &["list"]).await?["providers"].take())
}

#[tauri::command]
async fn logout(app: State<'_, App>, provider: String) -> Result<()> {
    run_quiet(app.helper(&["logout", &provider])?).await.map(|_| ())
}

#[tauri::command]
async fn login(handle: AppHandle, app: State<'_, App>, provider: String, kind: String) -> Result<()> {
    cancel_login(app.clone());
    let mut child = app
        .helper(&["login", &provider, &kind])?
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    let (stdin, stdout, stderr) =
        (child.stdin.take().unwrap(), child.stdout.take().unwrap(), child.stderr.take().unwrap());
    let id = child.id();
    *app.login.lock().unwrap() = Some((child, stdin));

    let events = handle.clone();
    let error = blocking(move || {
        let errors = std::thread::spawn(move || pi::tail(stderr));
        pi::read_records(stdout, |message| {
            if message["open"] == true {
                let _ = open_url(events.state(), message["url"].as_str().unwrap_or("").into());
            }
            let _ = events.emit("pi-auth", message);
        });
        errors.join().unwrap_or_default()
    })
    .await?;

    let mut slot = app.login.lock().unwrap();
    // Kosong atau sudah diganti berarti dibatalkan.
    if !slot.as_ref().is_some_and(|(child, _)| child.id() == id) {
        return Err("Login dibatalkan".into());
    }
    let (mut child, _) = slot.take().unwrap();
    match child.wait() {
        Ok(status) if status.success() => Ok(()),
        _ => Err(if error.is_empty() { "Login gagal".into() } else { error }),
    }
}

#[tauri::command]
fn answer_login(app: State<App>, id: String, value: String) -> Result<()> {
    if let Some((_, stdin)) = app.login.lock().unwrap().as_mut() {
        writeln!(stdin, "{}", json!({ "id": id, "value": value })).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn cancel_login(app: State<App>) {
    if let Some((mut child, _)) = app.login.lock().unwrap().take() {
        let _ = child.kill();
        let _ = child.wait();
    }
}

#[tauri::command]
fn custom_list(app: State<App>) -> Result<Vec<custom::Provider>> {
    custom::list(&app.agent("models.json")?)
}

#[tauri::command]
fn custom_save(app: State<App>, draft: custom::Draft) -> Result<String> {
    custom::save(&app.agent("models.json")?, &draft)
}

#[tauri::command]
fn custom_delete(app: State<App>, id: String) -> Result<()> {
    custom::delete(&app.agent("models.json")?, &id)
}

/// `stored` = pakai kunci milik provider yang sudah tersimpan.
#[tauri::command]
async fn custom_probe(
    app: State<'_, App>,
    base_url: String,
    api_key: Option<String>,
    stored: Option<String>,
) -> Result<custom::Probe> {
    let key = match (api_key, stored) {
        (None, Some(id)) => custom::stored_key(&app.agent("models.json")?, &id)?,
        (key, _) => key,
    };
    let env = app.env.clone();
    blocking(move || custom::probe(&base_url, key.as_deref(), &env)).await?
}

fn setup(handle: &AppHandle) -> std::result::Result<App, Box<dyn std::error::Error>> {
    let config = handle.path().app_config_dir()?;
    let data = handle.path().app_data_dir()?;
    std::fs::create_dir_all(&config)?;
    std::fs::create_dir_all(&data)?;
    std::fs::write(data.join("approval-gate.js"), include_str!("approval-gate.js"))?;
    std::fs::write(data.join("pi-helper.mjs"), include_str!("pi-helper.mjs"))?;
    // Hasil ubahan LibreOffice hanya berguna selama aplikasi terbuka; profilnya disimpan supaya cepat.
    for old in std::fs::read_dir(data.join("previews")).into_iter().flatten().flatten().filter(|e| e.file_name() != "profile") {
        let _ = std::fs::remove_dir_all(old.path());
    }
    let crashed = crash::watch(&data);
    let config = config.join("settings.json");
    let settings = Settings::load(std::fs::read_to_string(&config).ok());
    Ok(App {
        env: env::load_shell_env(),
        config,
        data,
        settings: Mutex::new(settings),
        pis: Default::default(),
        switching: Default::default(),
        login: Mutex::new(None),
        sessions: Default::default(),
        terminals: Default::default(),
        access: Default::default(),
        crashed: Mutex::new(crashed),
    })
}

/// Proses tampilan mati: bereskan yang ditinggalkannya, penerimanya terisi begitu semua pi berhenti.
fn clean_up(handle: &AppHandle) -> std::sync::mpsc::Receiver<()> {
    browser::close_all(handle);
    let app = handle.state::<App>();
    app.terminals.lock().unwrap().clear();
    let pis = std::mem::take(&mut *app.pis.lock().unwrap());
    *app.crashed.lock().unwrap() = Some(PathBuf::new());
    let (done, wait) = std::sync::mpsc::channel::<()>();
    std::thread::spawn(move || {
        pis.values().for_each(|pi| pi.stop());
        let _ = done.send(());
    });
    wait
}

/// Boleh dimuat ulang? Mati terus-menerus tidak akan sembuh dengan memuat ulang.
fn may_reload(last: &std::cell::Cell<(u32, std::time::Instant)>) -> bool {
    let (count, since) = last.get();
    let (count, since) = if since.elapsed().as_secs() > 60 { (1, std::time::Instant::now()) } else { (count + 1, since) };
    last.set((count, since));
    count <= 3
}

pub fn run() {
    os::start();
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|handle, _, _| {
            if let Some(window) = handle.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let state = setup(app.handle())?;
            app.manage(state);
            if let Some(window) = app.get_webview_window("main") {
                browser::install(&window)?;
                os::recover(&window)?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            info, choose_folder, open_tab, close_tab, save_tabs, command, respond_ui, save_prefs, save_rules,
            preview_rule, add_project, remove_project, git_branch, choose_files, attach_paths,
            open_terminal, write_terminal, resize_terminal, drawn_terminal, close_terminal,
            browser::browser_go, browser::browser_do, browser::browser_place, browser::browser_picture,
            browser::browser_forget, browser::browser_trust, browser::browser_certificate, browser::browser_hold, files::file_info, files::choose_file, files::file_bytes,
            files::file_text, files::file_save, files::file_committed, files::folder_list, files::project_files, files::open_code, files::file_sheet, files::file_office, files::open_file, list_sessions, search_sessions, delete_sessions, rename_session, export_sessions, session_folder,
            usage, instructions, save_instructions, prompts, save_prompt, delete_prompt, resources,
            toggle_resource, install_package, remove_package, mcp_servers, mcp_status, mcp_add, mcp_remove,
            mcp_enable, mcp_login, trusted_folders, trust_folder, defaults, set_default_model,
            set_default_level, pi_version, latest_pi_version, update_pi, notify, open_url, providers, logout,
            login, answer_login, cancel_login, custom_list, custom_save, custom_delete, custom_probe
        ])
        .build(tauri::generate_context!())
        .expect("gagal memulai Pi Desktop")
        .run(|handle, event| {
            if let RunEvent::Exit = event {
                let app = handle.state::<App>();
                cancel_login(app.clone());
                app.terminals.lock().unwrap().clear();
                let pis = std::mem::take(&mut *app.pis.lock().unwrap());
                std::thread::scope(|scope| {
                    for pi in pis.values() {
                        scope.spawn(|| pi.stop());
                    }
                });
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrates_v01_settings() {
        let old = r#"{"recents":["/a/satu","/a/satu","/b"],"approval":"edits","tabs":[{"cwd":"/","session":null}],"active":0}"#;
        let settings = Settings::load(Some(old.into()));
        assert_eq!(settings.projects.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["satu", "b"]);
        assert_eq!(settings.rules.mode, Mode::Edits);
        assert_eq!(settings.tabs[0].draft, "");

        let saved = serde_json::to_string(&settings).unwrap();
        assert!(!saved.contains("recents"));
        let again = Settings::load(Some(saved));
        assert_eq!((again.projects, again.rules.mode), (settings.projects, Mode::Edits));
    }
}
