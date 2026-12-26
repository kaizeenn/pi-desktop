//! Keputusan izin. Halaman "Uji perintah" dan permintaan nyata dari pi memakai fungsi yang sama.
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Default, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    #[default]
    Ask,
    Edits,
    Auto,
}

#[derive(Serialize, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Verdict {
    /// Ada di daftar selalu ditolak.
    Denied,
    /// Ada di daftar selalu boleh.
    Allowed,
    /// Diizinkan oleh mode "Izinkan edit".
    Edits,
    /// Diizinkan oleh mode otomatis.
    Auto,
    Query,
    Empty,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct Rules {
    pub mode: Mode,
    pub allow: Vec<String>,
    pub deny: Vec<String>,
}

/// Daftar awal untuk pemakaian pertama; setelah itu mengikuti pilihan pengguna.
impl Default for Rules {
    fn default() -> Self {
        Rules {
            mode: Mode::Ask,
            allow: vec!["git status".into(), "git diff".into()],
            deny: vec!["git reset --hard".into()],
        }
    }
}

impl Rules {
    /// Urutan: penolakan, izin eksplisit, mode, lalu tanya. Perintah harus sama persis.
    pub fn command(&self, text: &str) -> Verdict {
        let text = text.trim();
        let has = |list: &[String]| list.iter().any(|rule| rule.trim() == text);
        if text.is_empty() {
            Verdict::Empty
        } else if has(&self.deny) {
            Verdict::Denied
        } else if has(&self.allow) {
            Verdict::Allowed
        } else if self.mode == Mode::Auto {
            Verdict::Auto
        } else {
            Verdict::Query
        }
    }

    pub fn tool(&self, name: &str, input: &Value) -> Verdict {
        match name {
            // Di Windows, Pi bisa diatur memakai PowerShell sebagai ganti bash.
            "bash" | "powershell" => match self.command(input["command"].as_str().unwrap_or("")) {
                Verdict::Empty => Verdict::Query,
                verdict => verdict,
            },
            _ if self.mode == Mode::Auto => Verdict::Auto,
            "edit" | "write" if self.mode == Mode::Edits => Verdict::Edits,
            _ => Verdict::Query,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn rules(mode: Mode) -> Rules {
        Rules { mode, ..Rules::default() }
    }

    #[test]
    fn commands_match_exactly() {
        let ask = rules(Mode::Ask);
        assert_eq!(ask.command(" git status "), Verdict::Allowed);
        assert_eq!(ask.command("git status --short"), Verdict::Query);
        assert_eq!(ask.command("git status && rm -rf x"), Verdict::Query);
        assert_eq!(ask.command("git log"), Verdict::Query);
        assert_eq!(ask.command("  "), Verdict::Empty);
    }

    #[test]
    fn deny_beats_auto_and_allow() {
        let mut auto = rules(Mode::Auto);
        auto.allow.push("git reset --hard".into());
        assert_eq!(auto.command("git reset --hard"), Verdict::Denied);
        assert_eq!(auto.tool("bash", &json!({ "command": "git reset --hard" })), Verdict::Denied);
        assert_eq!(auto.command("git log"), Verdict::Auto);
    }

    #[test]
    fn edit_mode_does_not_authorize_commands() {
        let edits = rules(Mode::Edits);
        assert_eq!(edits.tool("write", &json!({})), Verdict::Edits);
        assert_eq!(edits.tool("bash", &json!({ "command": "git log" })), Verdict::Query);
        assert_eq!(rules(Mode::Auto).tool("powershell", &json!({ "command": "git reset --hard" })), Verdict::Denied);
        assert_eq!(edits.tool("alat_lain", &json!({})), Verdict::Query);
        assert_eq!(edits.tool("bash", &json!({})), Verdict::Query);
        assert_eq!(rules(Mode::Ask).tool("edit", &json!({})), Verdict::Query);
    }
}
