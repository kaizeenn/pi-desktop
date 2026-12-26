//! Provider dan model kustom di `models.json` milik pi.
//!
//! Aturannya mengikuti extension better-custom (MIT, (c) 2026 ratatulieoi,
//! https://github.com/ratatulieoi/better-custom) supaya keduanya bisa dipakai bergantian.
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::io::Write;
use std::path::Path;
use std::time::Duration;

use crate::env::{command as program, find_program, Env};

type Result<T> = std::result::Result<T, String>;

const LEVELS: [&str; 6] = ["off", "minimal", "low", "medium", "high", "xhigh"];
const BUILTIN: &[&str] = &[
    "anthropic", "openai", "azure-openai", "azure", "google", "vertex", "bedrock", "mistral", "groq", "cerebras",
    "xai", "openrouter", "vercel-ai-gateway", "zai", "huggingface", "kimi-for-coding", "minimax", "deepseek",
];

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Model {
    pub id: String,
    pub reasoning: String,
    pub vision: bool,
    pub context_window: Option<u64>,
    pub max_tokens: Option<u64>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Provider {
    pub id: String,
    pub api: String,
    pub base_url: String,
    /// Kunci tidak pernah dikirim ke tampilan, hanya ada atau tidaknya.
    pub has_key: bool,
    pub models: Vec<Model>,
}

#[derive(Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Draft {
    /// Nama lama; kosong untuk provider baru.
    pub original: Option<String>,
    pub id: String,
    pub api: String,
    pub ollama: bool,
    pub base_url: String,
    /// `None` = pertahankan, string kosong = tanpa kunci.
    pub api_key: Option<String>,
    pub models: Vec<Model>,
}

/// Model yang ditawarkan endpoint. Batas token hanya terisi bila endpoint menyebutkannya.
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    pub id: String,
    pub context_window: Option<u64>,
    pub max_tokens: Option<u64>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Probe {
    pub base_url: String,
    pub models: Vec<Found>,
}

/// Baca berkas JSON berupa objek; berkas yang belum ada dianggap kosong.
pub fn load_object(path: &Path) -> Result<Value> {
    let text = match std::fs::read_to_string(path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(format!("Gagal membaca {}: {e}", path.display())),
    };
    if text.trim().is_empty() {
        return Ok(json!({}));
    }
    // Jangan pernah menimpa berkas yang tidak bisa dipahami.
    let config: Value =
        serde_json::from_str(&text).map_err(|e| format!("{} bukan JSON yang valid: {e}", path.display()))?;
    if !config.is_object() {
        return Err(format!("{} harus berupa objek", path.display()));
    }
    Ok(config)
}

fn load(path: &Path) -> Result<Value> {
    let mut config = load_object(path)?;
    let root = config.as_object_mut().unwrap();
    if !root.get("providers").is_some_and(Value::is_object) {
        root.insert("providers".into(), json!({}));
    }
    Ok(config)
}

/// Tulis ke berkas sementara lalu ganti, supaya tidak pernah setengah jadi.
pub fn store(path: &Path, config: &Value) -> Result<()> {
    let target = dunce::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let write = || -> std::io::Result<()> {
        std::fs::create_dir_all(target.parent().unwrap_or(Path::new("/")))?;
        let temp = target.with_extension(format!("json.{}.tmp", std::process::id()));
        // Bisa berisi API key: hanya pemilik yang boleh membaca.
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        // Berisi API key, jadi hanya untuk pemiliknya. Di Windows folder pengguna sudah begitu.
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        let mut file = options.open(&temp)?;
        file.write_all(serde_json::to_string_pretty(config)?.as_bytes())?;
        file.write_all(b"\n")?;
        file.sync_all()?;
        std::fs::rename(temp, &target)
    };
    write().map_err(|e| format!("Gagal menulis {}: {e}", target.display()))
}

fn model_id(model: &Value) -> &str {
    model.as_str().or_else(|| model["id"].as_str()).unwrap_or("").trim()
}

fn read_reasoning(model: &Value) -> &'static str {
    if model["reasoning"] != true {
        return "off";
    }
    let map = &model["thinkingLevelMap"];
    if map["xhigh"].is_string() {
        return "xhigh";
    }
    LEVELS[1..5].iter().rev().find(|level| !map.get(**level).is_some_and(Value::is_null)).copied().unwrap_or("high")
}

fn read_model(model: &Value) -> Model {
    Model {
        id: model_id(model).to_string(),
        reasoning: read_reasoning(model).to_string(),
        vision: model["input"].as_array().is_some_and(|input| input.iter().any(|i| i == "image")),
        context_window: model["contextWindow"].as_u64(),
        max_tokens: model["maxTokens"].as_u64(),
    }
}

/// `xhigh` hanya aktif bila dipetakan; tingkat di atas batas dimatikan dengan `null`.
fn apply_reasoning(entry: &mut Map<String, Value>, ceiling: &str) {
    entry.remove("thinkingLevelMap");
    let ceiling = LEVELS.iter().position(|level| *level == ceiling).unwrap_or(0);
    if ceiling == 0 {
        entry.remove("reasoning");
        return;
    }
    entry.insert("reasoning".into(), json!(true));
    let mut map = Map::new();
    for (index, level) in LEVELS.iter().enumerate().skip(1) {
        if *level == "xhigh" {
            if ceiling == index {
                map.insert("xhigh".into(), json!("xhigh"));
            }
        } else if index > ceiling {
            map.insert(level.to_string(), Value::Null);
        }
    }
    if !map.is_empty() {
        entry.insert("thinkingLevelMap".into(), Value::Object(map));
    }
}

/// Ubah hanya yang berbeda agar field lain (biaya, header, dll.) tetap utuh.
fn merge_model(old: Option<&Value>, model: &Model) -> Value {
    let mut entry = old.and_then(Value::as_object).cloned().unwrap_or_default();
    let before = old.map(read_model);
    entry.insert("id".into(), json!(model.id.trim()));
    if before.as_ref().is_none_or(|b| b.vision != model.vision) {
        entry.insert("input".into(), if model.vision { json!(["text", "image"]) } else { json!(["text"]) });
    }
    if before.as_ref().is_none_or(|b| b.reasoning != model.reasoning) {
        apply_reasoning(&mut entry, &model.reasoning);
    }
    for (key, value) in [("contextWindow", model.context_window), ("maxTokens", model.max_tokens)] {
        match value.filter(|n| *n > 0) {
            Some(n) => entry.insert(key.into(), json!(n)),
            None => entry.remove(key),
        };
    }
    Value::Object(entry)
}

pub fn list(path: &Path) -> Result<Vec<Provider>> {
    let config = load(path)?;
    Ok(config["providers"]
        .as_object()
        .unwrap()
        .iter()
        .map(|(id, provider)| Provider {
            id: id.clone(),
            api: provider["api"].as_str().unwrap_or("").into(),
            base_url: provider["baseUrl"].as_str().unwrap_or("").into(),
            has_key: !matches!(provider["apiKey"].as_str(), None | Some("" | "dummy" | "ollama")),
            models: provider["models"].as_array().into_iter().flatten().map(read_model).collect(),
        })
        .collect())
}

pub fn save(path: &Path, draft: &Draft) -> Result<String> {
    let mut config = load(path)?;
    let providers = config["providers"].as_object_mut().unwrap();
    let original = draft.original.as_deref();
    // Nama yang tidak berubah dipakai apa adanya, walau bukan bentuk slug.
    let id = if original == Some(draft.id.as_str()) { draft.id.clone() } else { slugify(&draft.id) };
    if id.is_empty() {
        return Err("Isi nama provider".into());
    }
    if original != Some(id.as_str()) {
        if providers.contains_key(&id) {
            return Err(format!("Provider \"{id}\" sudah ada. Pakai nama lain."));
        }
        if BUILTIN.contains(&id.as_str()) {
            return Err(format!("\"{id}\" adalah nama provider bawaan pi. Pakai nama lain."));
        }
    }
    let old = match original {
        Some(name) => Some(providers.get(name).cloned().ok_or(format!("Provider \"{name}\" sudah tidak ada"))?),
        None => None,
    };
    let mut entry = old.as_ref().and_then(Value::as_object).cloned().unwrap_or_default();

    // Provider lama bisa jadi hanya menimpa sebagian setelan bawaan; jangan paksa lengkap.
    if old.is_none() || !draft.base_url.trim().is_empty() {
        entry.insert("baseUrl".into(), json!(normalize_endpoint(&draft.base_url, &draft.api)?));
    }
    if !draft.api.is_empty() {
        entry.insert("api".into(), json!(draft.api));
    }
    let placeholder = if draft.ollama { "ollama" } else { "dummy" };
    match draft.api_key.as_deref().map(str::trim) {
        Some("") => drop(entry.insert("apiKey".into(), json!(placeholder))),
        Some(key) => drop(entry.insert("apiKey".into(), json!(key))),
        None if old.is_none() => drop(entry.insert("apiKey".into(), json!(placeholder))),
        None => {}
    }
    if draft.ollama && old.is_none() {
        entry.insert("compat".into(), json!({ "supportsDeveloperRole": false, "supportsReasoningEffort": false }));
    }

    let before = entry.get("models").and_then(Value::as_array).cloned().unwrap_or_default();
    let mut models: Vec<Value> = Vec::new();
    for model in draft.models.iter().filter(|model| !model.id.trim().is_empty()) {
        if models.iter().any(|m| model_id(m) == model.id.trim()) {
            return Err(format!("Model \"{}\" tercantum dua kali", model.id.trim()));
        }
        models.push(merge_model(before.iter().find(|m| model_id(m) == model.id.trim()), model));
    }
    if models.is_empty() && old.is_none() {
        return Err("Tambahkan minimal satu model".into());
    }
    if !models.is_empty() || entry.contains_key("models") {
        entry.insert("models".into(), Value::Array(models));
    }

    let entry = Value::Object(entry);
    match original {
        // Susun ulang supaya provider yang diganti namanya tetap di posisinya.
        Some(name) => {
            *providers = std::mem::take(providers)
                .into_iter()
                .map(|(key, value)| if key == name { (id.clone(), entry.clone()) } else { (key, value) })
                .collect();
        }
        None => drop(providers.insert(id.clone(), entry)),
    }
    store(path, &config)?;
    Ok(id)
}

pub fn delete(path: &Path, id: &str) -> Result<()> {
    let mut config = load(path)?;
    config["providers"].as_object_mut().unwrap().shift_remove(id).ok_or("Provider tidak ditemukan")?;
    store(path, &config)
}

/// Kunci yang tersimpan, untuk memeriksa ulang tanpa memintanya lagi.
pub fn stored_key(path: &Path, id: &str) -> Result<Option<String>> {
    Ok(load(path)?["providers"][id]["apiKey"].as_str().map(str::to_string))
}

fn resolve_key(raw: &str, env: &Env) -> Option<String> {
    let value = if let Some(command) = raw.strip_prefix('!') {
        let (shell, flag) = match find_program(env, "sh").or_else(|| find_program(env, "bash")) {
            None if cfg!(windows) => ("cmd".into(), "/C"),
            shell => (shell.unwrap_or("sh".into()), "-c"),
        };
        let output = program(shell, env).args([flag, command]).output().ok()?;
        String::from_utf8(output.stdout).ok()?
    } else if let Some(name) = raw.strip_prefix('$') {
        env.get(name.trim_start_matches('{').trim_end_matches('}'))?.clone()
    } else {
        raw.to_string()
    };
    let value = value.trim();
    (!matches!(value, "" | "dummy" | "ollama")).then(|| value.to_string())
}

/// Tanyakan daftar model ke endpoint. Bila alamat tanpa path gagal, coba `/v1`.
pub fn probe(base_url: &str, key: Option<&str>, env: &Env) -> Result<Probe> {
    let base = normalize_endpoint(base_url, "openai-completions")?;
    let key = key.and_then(|key| resolve_key(key, env));
    let bare = base.splitn(4, '/').nth(3).is_none();
    let mut candidates = vec![base.clone()];
    if bare {
        candidates.insert(0, format!("{base}/v1"));
    }
    let mut error = String::new();
    for base_url in candidates {
        match fetch_models(&base_url, key.as_deref()) {
            Ok(models) => return Ok(Probe { base_url, models }),
            Err(e) if error.is_empty() => error = e,
            Err(_) => {}
        }
    }
    Err(error)
}

fn fetch_models(base: &str, key: Option<&str>) -> Result<Vec<Found>> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(12)))
        .http_status_as_error(false)
        .build()
        .into();
    let mut request = agent.get(format!("{base}/models")).header("accept", "application/json");
    if let Some(key) = key {
        request = request.header("authorization", format!("Bearer {key}"));
    }
    let mut response = request.call().map_err(|e| format!("Tidak bisa terhubung ke {base}: {e}"))?;
    let status = response.status().as_u16();
    match status {
        200..=299 => {}
        401 | 403 => return Err(format!("Endpoint menolak API key (HTTP {status})")),
        _ => return Err(format!("Endpoint menjawab HTTP {status} untuk {base}/models")),
    }
    let text = response.body_mut().read_to_string().map_err(|e| e.to_string())?;
    let body: Value = serde_json::from_str(&text).map_err(|_| format!("Jawaban {base}/models bukan JSON"))?;
    read_models(&body)
}

fn read_models(body: &Value) -> Result<Vec<Found>> {
    let items = body.as_array().or_else(|| body["data"].as_array()).ok_or("Endpoint tidak memberi daftar model")?;
    let number = |item: &Value, keys: &[&str]| keys.iter().find_map(|key| item[*key].as_u64()).filter(|n| *n > 0);
    let mut models: Vec<Found> = items
        .iter()
        .filter(|item| !model_id(item).is_empty())
        .map(|item| Found {
            id: model_id(item).to_string(),
            // OpenRouter dan sejenisnya, vLLM, lalu LM Studio.
            context_window: number(item, &["context_length", "max_model_len", "max_context_length"]),
            max_tokens: number(item, &["max_completion_tokens", "max_output_tokens"]),
        })
        .collect();
    models.sort_by(|a, b| a.id.cmp(&b.id));
    models.dedup_by(|a, b| a.id == b.id);
    Ok(models)
}

fn is_local(host: &str) -> bool {
    if host.starts_with("localhost") || host.starts_with('[') {
        return true;
    }
    let ip = host.split([':', '/']).next().unwrap_or("");
    ip.parse::<std::net::Ipv4Addr>().is_ok_and(|ip| ip.is_loopback() || ip.is_private() || ip.is_unspecified())
}

/// Lengkapi skema dan buang akhiran jalur API yang sering ikut tersalin.
fn normalize_endpoint(input: &str, api: &str) -> Result<String> {
    let input = input.trim();
    if input.is_empty() {
        return Err("Isi alamat endpoint".into());
    }
    let full = match input.split_once("://") {
        Some(("http" | "https", _)) => input.to_string(),
        Some(_) => return Err("Alamat harus http atau https".into()),
        None => format!("{}://{input}", if is_local(input) { "http" } else { "https" }),
    };
    let mut url = full.split(['?', '#']).next().unwrap().trim_end_matches('/').to_string();
    let suffixes: &[&str] = match api {
        "anthropic-messages" => &["/messages"],
        _ => &["/chat/completions", "/responses", "/completions", "/models"],
    };
    if let Some(short) = suffixes.iter().find_map(|suffix| url.strip_suffix(suffix)) {
        url = short.trim_end_matches('/').to_string();
    }
    let host = url.split_once("://").map(|(_, rest)| rest).unwrap_or("");
    if host.is_empty() || host.starts_with(['/', ':']) || url.contains(char::is_whitespace) {
        return Err("Alamat endpoint tidak valid".into());
    }
    Ok(url)
}

fn slugify(value: &str) -> String {
    value
        .to_lowercase()
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("-")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn model(id: &str, reasoning: &str) -> Model {
        Model { id: id.into(), reasoning: reasoning.into(), vision: true, ..Default::default() }
    }

    fn draft(id: &str) -> Draft {
        Draft {
            id: id.into(),
            api: "openai-completions".into(),
            base_url: "localhost:9/v1/chat/completions".into(),
            models: vec![model("m1", "xhigh")],
            ..Default::default()
        }
    }

    #[test]
    fn endpoints() {
        let openai = |s| normalize_endpoint(s, "openai-completions");
        assert_eq!(openai("api.x.com/v1/models/").unwrap(), "https://api.x.com/v1");
        assert_eq!(openai("192.168.1.5:8000/v1").unwrap(), "http://192.168.1.5:8000/v1");
        assert_eq!(openai("172.32.0.1").unwrap(), "https://172.32.0.1");
        assert_eq!(normalize_endpoint("https://a.com/v1/messages", "anthropic-messages").unwrap(), "https://a.com/v1");
        for bad in ["", "ftp://a.com", "https://", "a b.com"] {
            assert!(openai(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn reads_model_limits() {
        let body = json!({ "data": [{ "id": "b", "context_length": 272000, "max_completion_tokens": 128000 }, { "id": "a" }, { "id": "a" }, {}] });
        let models = read_models(&body).unwrap();
        assert_eq!(models.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(), ["a", "b"]);
        assert_eq!((models[0].context_window, models[1].context_window), (None, Some(272000)));
        assert_eq!(models[1].max_tokens, Some(128000));
        assert!(read_models(&json!({ "error": "x" })).is_err());
    }

    #[test]
    fn reasoning_round_trips() {
        for level in LEVELS {
            let entry = merge_model(None, &model("m", level));
            assert_eq!(read_reasoning(&entry), level);
        }
    }

    #[test]
    fn add_edit_rename_delete_preserves_unknown_fields() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("sub/models.json");
        save(&path, &draft("Punya Saya")).unwrap();
        save(&path, &draft("dua")).unwrap();
        assert!(save(&path, &draft("dua")).is_err(), "nama ganda");
        assert!(save(&path, &draft("openai")).is_err(), "nama bawaan");

        // Field yang tidak dikenal GUI harus selamat.
        let mut config = load(&path).unwrap();
        config["providers"]["punya-saya"]["headers"] = json!({ "x": "1" });
        config["providers"]["punya-saya"]["apiKey"] = json!("rahasia");
        config["providers"]["punya-saya"]["models"][0]["cost"] = json!({ "input": 3 });
        config["providers"]["punya-saya"]["models"][0]["thinkingLevelMap"]["xhigh"] = json!("max");
        store(&path, &config).unwrap();

        let mut edit = draft("Nama Baru");
        edit.original = Some("punya-saya".into());
        edit.models[0].context_window = Some(9000);
        edit.models.push(model("m2", "low"));
        assert_eq!(save(&path, &edit).unwrap(), "nama-baru");

        let config = load(&path).unwrap();
        let ids: Vec<_> = config["providers"].as_object().unwrap().keys().cloned().collect();
        assert_eq!(ids, ["nama-baru", "dua"]);
        let provider = &config["providers"]["nama-baru"];
        assert_eq!(provider["baseUrl"], "http://localhost:9/v1");
        assert_eq!(provider["headers"]["x"], "1");
        assert_eq!(provider["apiKey"], "rahasia");
        assert_eq!(provider["models"][0]["cost"]["input"], 3);
        assert_eq!(provider["models"][0]["thinkingLevelMap"]["xhigh"], "max");
        assert_eq!(provider["models"][0]["contextWindow"], 9000);
        assert!(list(&path).unwrap()[0].has_key);

        delete(&path, "nama-baru").unwrap();
        assert_eq!(list(&path).unwrap().len(), 1);
    }

    #[test]
    fn never_overwrites_broken_config() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("models.json");
        std::fs::write(&path, "{ rusak").unwrap();
        assert!(save(&path, &draft("x")).is_err());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "{ rusak");
    }
}
