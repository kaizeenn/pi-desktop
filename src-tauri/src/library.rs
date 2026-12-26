//! Berkas milik pi yang disunting dari Pengaturan: instruksi, prompt tersimpan, dan server MCP.
use serde::Serialize;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

use crate::custom;

type Result<T> = std::result::Result<T, String>;

/// Urutan yang dipakai pi untuk memilih satu berkas instruksi per folder.
const CONTEXT_FILES: [&str; 5] = ["AGENTS.override.md", "AGENTS.md", "AGENTS.MD", "CLAUDE.md", "CLAUDE.MD"];

#[derive(Serialize)]
pub struct Instructions {
    pub path: String,
    pub name: String,
    pub text: String,
}

fn read(path: &Path) -> Result<String> {
    match std::fs::read_to_string(path) {
        Ok(text) => Ok(text),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(e) => Err(format!("Gagal membaca {}: {e}", path.display())),
    }
}

fn write(path: &Path, text: &str) -> Result<()> {
    std::fs::create_dir_all(path.parent().unwrap_or(Path::new("/")))
        .and_then(|_| std::fs::write(path, text))
        .map_err(|e| format!("Gagal menulis {}: {e}", path.display()))
}

fn context_file(dir: &Path) -> PathBuf {
    CONTEXT_FILES.iter().map(|name| dir.join(name)).find(|p| p.is_file()).unwrap_or_else(|| dir.join("AGENTS.md"))
}

pub fn instructions(dir: &Path) -> Result<Instructions> {
    let path = context_file(dir);
    Ok(Instructions {
        text: read(&path)?,
        name: path.file_name().unwrap_or_default().to_string_lossy().into_owned(),
        path: crate::env::shown(&path),
    })
}

/// `before` adalah isi saat dibuka; tolak bila berkasnya sudah berubah di luar aplikasi.
pub fn save_instructions(dir: &Path, before: &str, text: &str) -> Result<()> {
    let path = context_file(dir);
    if read(&path)? != before {
        return Err("Berkas ini berubah di luar aplikasi. Buka ulang halaman ini supaya perubahan itu tidak tertimpa.".into());
    }
    write(&path, text)
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Prompt {
    pub name: String,
    pub text: String,
}

/// Pisahkan frontmatter (termasuk pembatasnya) dari isi.
fn split_frontmatter(text: &str) -> (&str, &str) {
    if let Some(rest) = text.strip_prefix("---\n") {
        if let Some(end) = rest.find("\n---\n") {
            return text.split_at(4 + end + 5);
        }
    }
    ("", text)
}

pub fn prompt_path(dir: &Path, name: &str) -> Result<PathBuf> {
    let valid = !name.is_empty() && name.chars().all(|c| c.is_alphanumeric() || c == '-' || c == '_');
    if !valid {
        return Err("Gunakan nama unik tanpa spasi, misalnya /tes.".into());
    }
    Ok(dir.join(format!("{name}.md")))
}

pub fn prompts(dir: &Path) -> Vec<Prompt> {
    let mut list: Vec<Prompt> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|e| e == "md"))
        .filter_map(|path| {
            let text = std::fs::read_to_string(&path).ok()?;
            Some(Prompt {
                name: path.file_stem()?.to_string_lossy().into_owned(),
                text: split_frontmatter(&text).1.trim().to_string(),
            })
        })
        .collect();
    list.sort_by(|a, b| a.name.cmp(&b.name));
    list
}

pub fn save_prompt(dir: &Path, original: Option<&str>, name: &str, text: &str) -> Result<()> {
    let target = prompt_path(dir, name)?;
    let source = original.map(|name| prompt_path(dir, name)).transpose()?;
    if source.as_ref() != Some(&target) && target.exists() {
        return Err("Gunakan nama unik tanpa spasi, misalnya /tes.".into());
    }
    let old = source.as_deref().map(read).transpose()?.unwrap_or_default();
    write(&target, &format!("{}{}\n", split_frontmatter(&old).0, text.trim()))?;
    match source {
        Some(source) if source != target => std::fs::remove_file(source).map_err(|e| e.to_string()),
        _ => Ok(()),
    }
}

#[derive(Serialize)]
pub struct Server {
    pub name: String,
    pub address: String,
    pub enabled: bool,
}

/// `env` dan `headers` bisa berisi rahasia, jadi tidak dikirim ke tampilan.
pub fn servers(path: &Path) -> Result<Vec<Server>> {
    let config = custom::load_object(path)?;
    Ok(config["mcpServers"]
        .as_object()
        .into_iter()
        .flatten()
        .map(|(name, server)| Server {
            name: name.clone(),
            address: server["url"].as_str().map(str::to_string).unwrap_or_else(|| {
                let args = server["args"].as_array().into_iter().flatten().filter_map(Value::as_str);
                server["command"].as_str().into_iter().chain(args).collect::<Vec<_>>().join(" ")
            }),
            enabled: server["enabled"] != false,
        })
        .collect())
}

pub fn enable_server(path: &Path, name: &str, enabled: bool) -> Result<()> {
    let mut config = custom::load_object(path)?;
    let server = config["mcpServers"]
        .get_mut(name)
        .and_then(Value::as_object_mut)
        .ok_or("Server ini sudah tidak ada")?;
    if enabled {
        server.shift_remove("enabled");
    } else {
        server.insert("enabled".into(), json!(false));
    }
    custom::store(path, &config)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prompts_keep_frontmatter_and_reject_bad_names() {
        let dir = tempfile::tempdir().unwrap();
        let dir = dir.path();
        std::fs::write(dir.join("review.md"), "---\ndescription: Tinjau\n---\nTinjau kode.\n").unwrap();
        assert_eq!(prompts(dir), [Prompt { name: "review".into(), text: "Tinjau kode.".into() }]);

        save_prompt(dir, Some("review"), "tinjau", "Tinjau semua.").unwrap();
        assert_eq!(std::fs::read_to_string(dir.join("tinjau.md")).unwrap(), "---\ndescription: Tinjau\n---\nTinjau semua.\n");
        assert!(!dir.join("review.md").exists());

        assert!(save_prompt(dir, None, "tinjau", "x").is_err(), "nama ganda");
        assert!(save_prompt(dir, None, "../luar", "x").is_err(), "keluar folder");
        assert!(save_prompt(dir, None, "dua kata", "x").is_err());
    }

    #[test]
    fn instructions_refuse_to_overwrite_outside_changes() {
        let dir = tempfile::tempdir().unwrap();
        let dir = dir.path();
        assert_eq!(instructions(dir).unwrap().name, "AGENTS.md");
        save_instructions(dir, "", "satu").unwrap();
        assert!(save_instructions(dir, "", "dua").is_err());
        assert_eq!(instructions(dir).unwrap().text, "satu");
        std::fs::remove_file(dir.join("AGENTS.md")).unwrap();
        std::fs::write(dir.join("CLAUDE.md"), "x").unwrap();
        assert_eq!(instructions(dir).unwrap().name, "CLAUDE.md");
    }

    #[test]
    fn toggles_server_without_losing_fields() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("mcp.json");
        std::fs::write(&path, r#"{"mcpServers":{"a":{"command":"npx","args":["-y","x"],"env":{"K":"rahasia"}}}}"#).unwrap();
        enable_server(&path, "a", false).unwrap();
        let list = servers(&path).unwrap();
        assert_eq!((list[0].address.as_str(), list[0].enabled), ("npx -y x", false));
        assert!(!serde_json::to_string(&list).unwrap().contains("rahasia"));
        enable_server(&path, "a", true).unwrap();
        assert!(std::fs::read_to_string(&path).unwrap().contains("rahasia"));
        assert!(servers(&path).unwrap()[0].enabled);
        assert!(enable_server(&path, "b", true).is_err());
    }
}
