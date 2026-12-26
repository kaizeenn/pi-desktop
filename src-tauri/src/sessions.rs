//! Daftar percakapan, dibaca langsung dari berkas sesi JSONL milik pi.
use crate::env::{shown, slashed};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

/// Penanda lampiran yang ditambahkan aplikasi di akhir pesan (lihat src/state.ts).
const ATTACHED: &str = "<attached_files>";

/// Hasil baca per berkas, dipakai ulang selama waktu ubahnya sama.
pub type Cache = HashMap<PathBuf, (u64, Option<Session>)>;

#[derive(Serialize, Debug, Clone)]
pub struct Session {
    pub path: String,
    pub title: String,
    pub cwd: String,
    pub modified: u64,
}

/// Percakapan terbaru dari semua folder. pi menaruhnya di subfolder per proyek,
/// atau langsung di akar bila memakai folder sesi khusus.
pub fn list(root: &Path, cache: &mut Cache) -> Vec<Session> {
    let files = files(root);
    let mut fresh = Cache::with_capacity(files.len());
    let mut sessions = Vec::new();
    for (modified, path) in files {
        let session = match cache.remove(&path) {
            Some((time, session)) if time == modified => session,
            _ => read(&path, modified),
        };
        sessions.extend(session.clone());
        fresh.insert(path, (modified, session));
    }
    *cache = fresh;
    sessions
}

/// Semua berkas sesi, terbaru lebih dulu.
fn files(root: &Path) -> Vec<(u64, PathBuf)> {
    let mut files = Vec::new();
    collect(root, true, &mut files);
    files.sort_by_key(|(modified, _)| std::cmp::Reverse(*modified));
    files
}

fn collect(dir: &Path, nested: bool, files: &mut Vec<(u64, PathBuf)>) {
    for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let path = entry.path();
        if path.is_dir() {
            if nested {
                collect(&path, false, files);
            }
        } else if path.extension().is_some_and(|e| e == "jsonl") {
            let modified = entry.metadata().ok().and_then(|m| m.modified().ok());
            if let Some(age) = modified.and_then(|m| m.duration_since(UNIX_EPOCH).ok()) {
                files.push((age.as_millis() as u64, path));
            }
        }
    }
}

/// pi mengganti `/skill:nama` dengan seluruh isi skill; kembalikan ke yang diketik pengguna (sama dengan `detach` di state.ts).
fn as_typed(text: String) -> String {
    let skill = text.strip_prefix("<skill name=\"").and_then(|rest| rest.split_once('"'));
    match skill.and_then(|(name, rest)| Some((name, rest.split_once("\n</skill>")?.1))) {
        Some((name, rest)) => format!("/skill:{name} {rest}"),
        None => text,
    }
}

fn read(path: &Path, modified: u64) -> Option<Session> {
    let mut lines = BufReader::new(File::open(path).ok()?).lines().map_while(Result::ok);
    let header: Value = serde_json::from_str(&lines.next()?).ok()?;
    if header["type"] != "session" {
        return None;
    }
    let cwd = header["cwd"].as_str().filter(|cwd| !cwd.is_empty())?.to_string();
    let (mut first, mut name) = (None, None);
    for line in lines {
        // Baris bisa sangat besar (gambar, keluaran tool); parse hanya yang perlu.
        if first.is_none() && line.contains("\"role\":\"user\"") {
            first = serde_json::from_str::<Value>(&line).ok().and_then(|e| user_text(&e)).map(as_typed);
        } else if line.starts_with("{\"type\":\"session_info\"") {
            name = serde_json::from_str::<Value>(&line)
                .ok()
                .and_then(|e| e["name"].as_str().map(str::to_string));
        }
    }
    let first = first?;
    let title = name.filter(|n| !n.trim().is_empty()).unwrap_or(first);
    Some(Session {
        path: shown(path),
        title: title.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(120).collect(),
        cwd: slashed(cwd),
        modified,
    })
}

fn user_text(entry: &Value) -> Option<String> {
    let message = &entry["message"];
    if message["role"] != "user" {
        return None;
    }
    let text = match &message["content"] {
        Value::String(text) => text.clone(),
        Value::Array(blocks) => blocks.iter().filter_map(|b| b["text"].as_str()).collect::<Vec<_>>().join(" "),
        _ => String::new(),
    };
    // Potongan kode dari editor dan daftar lampiran selalu di belakang yang diketik.
    let text = text.split(ATTACHED).next().unwrap_or("").split("<selected_code file=").next().unwrap_or("");
    Some(if text.trim().is_empty() { "Lampiran".into() } else { text.to_string() })
}

fn lines(path: &Path) -> impl Iterator<Item = String> {
    File::open(path).into_iter().flat_map(|file| BufReader::new(file).lines().map_while(Result::ok))
}

/// Teks yang diketik pengguna atau ditulis model; keluaran tool tidak ikut.
fn spoken(message: &Value) -> String {
    if message["role"] != "user" && message["role"] != "assistant" {
        return String::new();
    }
    match &message["content"] {
        Value::String(text) => text.clone(),
        Value::Array(blocks) => blocks.iter().filter_map(|b| b["text"].as_str()).collect::<Vec<_>>().join("\n"),
        _ => String::new(),
    }
}

/// Berkas percakapan yang isi pesannya memuat `query`.
pub fn search(root: &Path, query: &str) -> Vec<String> {
    let query = query.to_lowercase();
    files(root)
        .into_iter()
        .filter(|(_, path)| {
            lines(path).filter(|line| line.starts_with("{\"type\":\"message\"")).any(|line| {
                serde_json::from_str::<Value>(&line)
                    .is_ok_and(|entry| spoken(&entry["message"]).to_lowercase().contains(&query))
            })
        })
        .map(|(_, path)| shown(&path))
        .collect()
}

/// Semua percakapan beserta pesannya, untuk diekspor.
pub fn export(sessions: &[Session]) -> Value {
    sessions
        .iter()
        .map(|session| {
            let messages: Vec<Value> = lines(Path::new(&session.path))
                .filter_map(|line| serde_json::from_str::<Value>(&line).ok())
                .filter(|entry| entry["type"] == "message" && entry["message"]["role"] != "system")
                .map(|mut entry| entry["message"].take())
                .collect();
            json!({ "title": session.title, "folder": session.cwd, "modified": session.modified, "messages": messages })
        })
        .collect()
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Usage {
    /// Waktu ISO 8601; pengelompokan per hari dilakukan di tampilan sesuai zona waktu.
    pub time: String,
    pub model: String,
    pub cwd: String,
    pub tokens: u64,
    pub cost: f64,
}

/// Pemakaian sejak `since` (milidetik). Entri yang ikut tersalin saat sesi dicabangkan dihitung sekali.
pub fn usage(root: &Path, since: u64) -> Vec<Usage> {
    let mut seen = HashSet::new();
    let mut found = Vec::new();
    for (_, path) in files(root).into_iter().take_while(|(modified, _)| *modified >= since) {
        let mut cwd = String::new();
        for line in lines(&path) {
            if cwd.is_empty() && line.starts_with("{\"type\":\"session\"") {
                let header: Value = serde_json::from_str(&line).unwrap_or_default();
                cwd = header["cwd"].as_str().unwrap_or("").to_string();
            }
            if !line.contains("\"usage\":") {
                continue;
            }
            let Ok(entry) = serde_json::from_str::<Value>(&line) else { continue };
            let source = if entry["type"] == "message" { &entry["message"] } else { &entry };
            let usage = &source["usage"];
            let tokens = usage["totalTokens"].as_u64().unwrap_or(0);
            let time = entry["timestamp"].as_str().unwrap_or("").to_string();
            if tokens == 0 || !seen.insert((entry["id"].to_string(), time.clone())) {
                continue;
            }
            found.push(Usage {
                time,
                model: source["model"].as_str().unwrap_or("").to_string(),
                cwd: cwd.clone(),
                tokens,
                cost: usage["cost"]["total"].as_f64().unwrap_or(0.0),
            });
        }
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_all_folders_and_prefers_name() {
        let dir = tempfile::tempdir().unwrap();
        let write = |name: &str, body: &str| std::fs::write(dir.path().join(name), body).unwrap();
        let user = r#"{"type":"message","id":"1","message":{"role":"user","content":[{"type":"text","text":"halo\n dunia"}]}}"#;
        write("a.jsonl", &format!("{{\"type\":\"session\",\"cwd\":\"/p\"}}\n{user}\n"));
        write("b.jsonl", &format!("{{\"type\":\"session\",\"cwd\":\"/p\"}}\n{user}\n{{\"type\":\"session_info\",\"name\":\"Nama\"}}\n"));
        std::fs::create_dir(dir.path().join("sub")).unwrap();
        write("sub/lain.jsonl", &format!("{{\"type\":\"session\",\"cwd\":\"/q\"}}\n{user}\n"));
        write("kosong.jsonl", "{\"type\":\"session\",\"cwd\":\"/p\"}\n");
        let mut titles: Vec<_> = list(dir.path(), &mut Cache::new()).into_iter().map(|s| format!("{} {}", s.cwd, s.title)).collect();
        titles.sort();
        assert_eq!(titles, ["/p Nama", "/p halo dunia", "/q halo dunia"]);
    }

    #[test]
    fn shows_skill_commands_as_typed() {
        let text = |tail: &str| format!("<skill name=\"kreativ\" location=\"/x\">\nisi\n</skill>{tail}");
        assert_eq!(as_typed(text("\n\nbuat logo")).split_whitespace().collect::<Vec<_>>(), ["/skill:kreativ", "buat", "logo"]);
        assert_eq!(as_typed(text("")).trim(), "/skill:kreativ");
        assert_eq!(as_typed("halo".into()), "halo");
    }

    #[test]
    fn searches_spoken_text_and_counts_usage_once() {
        let dir = tempfile::tempdir().unwrap();
        let body = r#"{"type":"session","cwd":"/p"}
{"type":"message","id":"1","timestamp":"2026-01-01T00:00:00Z","message":{"role":"user","content":"Halo Dunia\n\n<attached_files>\n/x\n</attached_files>"}}
{"type":"message","id":"2","timestamp":"2026-01-01T00:00:01Z","message":{"role":"assistant","model":"m","content":[{"type":"text","text":"baik"}],"usage":{"totalTokens":12,"cost":{"total":0.5}}}}
{"type":"message","id":"3","timestamp":"2026-01-01T00:00:02Z","message":{"role":"toolResult","content":[{"type":"text","text":"rahasia"}]}}
"#;
        std::fs::write(dir.path().join("a.jsonl"), body).unwrap();
        std::fs::write(dir.path().join("cabang.jsonl"), body).unwrap();
        assert_eq!(search(dir.path(), "halo dunia").len(), 2);
        assert_eq!(search(dir.path(), "rahasia").len(), 0);
        let used = usage(dir.path(), 0);
        assert_eq!(used.len(), 1);
        assert_eq!((used[0].tokens, used[0].cost, used[0].cwd.as_str()), (12, 0.5, "/p"));
        assert!(usage(dir.path(), u64::MAX).is_empty());
        let sessions = list(dir.path(), &mut Cache::new());
        assert_eq!(sessions[0].title, "Halo Dunia");
        assert_eq!(export(&sessions)[0]["messages"].as_array().unwrap().len(), 3);
    }
}
