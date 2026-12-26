//! Lingkungan shell pengguna dan pencarian program.
use std::collections::HashMap;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::process::Command;
#[cfg(unix)]
use std::{io::Read, os::unix::process::CommandExt, process::Stdio, sync::mpsc, time::Duration};

pub type Env = HashMap<String, String>;

#[cfg(unix)]
const MARKER: &str = "__PI_GUI_ENV__";

/// Program dengan lingkungan pengguna. Di Windows tanpa jendela konsol yang berkedip.
pub fn command(program: impl AsRef<OsStr>, env: &Env) -> Command {
    let mut command = Command::new(program);
    command.env_clear().envs(env);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

/// Jalur untuk tampilan: selalu memakai `/`, yang juga diterima Windows.
pub fn shown(path: &Path) -> String {
    slashed(path.to_string_lossy().into_owned())
}
pub fn slashed(path: String) -> String {
    if cfg!(windows) { path.replace('\\', "/") } else { path }
}

/// Aplikasi yang dibuka dari menu tidak mewarisi PATH (nvm, npm global) dan API key
/// dari .bashrc/.zshrc, jadi ambil sekali dari login shell.
#[cfg(unix)]
pub fn load_shell_env() -> Env {
    let mut env = without_appimage(crate::graphics::restore(std::env::vars().collect()));
    if let Some(output) = env.get("SHELL").and_then(|shell| capture(shell, &env)) {
        env.extend(parse_env(&output));
    }
    env
}

/// Di Windows semuanya sudah ada di lingkungan pengguna; samakan namanya saja.
#[cfg(windows)]
pub fn load_shell_env() -> Env {
    // Nama variabel Windows tidak membedakan huruf besar, HashMap iya.
    let mut env: Env = std::env::vars().map(|(name, value)| (if name.eq_ignore_ascii_case("path") { "PATH".into() } else { name }, value)).collect();
    if !env.contains_key("HOME") {
        if let Some(home) = env.get("USERPROFILE").cloned() {
            env.insert("HOME".into(), home);
        }
    }
    // Tempat `npm install -g`. Belum tentu ada di PATH bila Node baru saja dipasang.
    if let Some(npm) = env.get("APPDATA").map(|dir| format!("{dir}\\npm")) {
        let path = env.entry("PATH".into()).or_default();
        if !path.split(';').any(|dir| dir.trim_end_matches('\\').eq_ignore_ascii_case(&npm)) {
            *path = format!("{path};{npm}");
        }
    }
    env
}

#[cfg(unix)]
fn capture(shell: &str, env: &Env) -> Option<Vec<u8>> {
    let mut command = Command::new(shell);
    command
        .env_clear()
        .envs(env)
        .args(["-ilc", &format!("printf '{MARKER}'; env -0")])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    // Lepas dari terminal agar shell interaktif tidak berebut kendali terminal.
    unsafe {
        command.pre_exec(|| {
            libc::setsid();
            Ok(())
        });
    }
    let mut child = command.spawn().ok()?;
    let mut stdout = child.stdout.take()?;
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let mut buffer = Vec::new();
        let _ = stdout.read_to_end(&mut buffer);
        let _ = tx.send(buffer);
    });
    let output = rx.recv_timeout(Duration::from_secs(5)).ok();
    if output.is_none() {
        let _ = child.kill();
    }
    let _ = child.wait();
    output
}

#[cfg(unix)]
fn parse_env(output: &[u8]) -> Env {
    let text = String::from_utf8_lossy(output);
    let Some((_, vars)) = text.split_once(MARKER) else {
        return Env::new();
    };
    vars.split('\0')
        .filter_map(|line| line.split_once('='))
        .filter(|(name, _)| !name.is_empty())
        .map(|(name, value)| (name.to_string(), value.to_string()))
        .collect()
}

pub fn find_program(env: &Env, name: &str) -> Option<PathBuf> {
    std::env::split_paths(env.get("PATH")?)
        .flat_map(|dir| ENDINGS.iter().map(move |end| dir.join(format!("{name}{end}"))))
        .find(|path| path.is_file())
}
/// npm juga menaruh skrip `sh` tanpa akhiran di Windows, yang tidak bisa dijalankan langsung.
const ENDINGS: &[&str] = if cfg!(windows) { &[".exe", ".cmd", ".bat"] } else { &[""] };

/// Perintah untuk menjalankan pi. Di Windows langsung lewat Node, karena `pi.cmd` hanya perantara
/// yang tidak ikut meneruskan penghentian.
pub fn pi(env: &Env) -> Option<Command> {
    let program = find_program(env, "pi")?;
    #[cfg(windows)]
    if let (Some(root), Some(node)) = (pi_package_dir(&program), find_program(env, "node")) {
        let package: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(root.join("package.json")).ok()?).ok()?;
        if let Some(script) = package["bin"]["pi"].as_str().or(package["bin"].as_str()) {
            let mut command = command(node, env);
            command.arg(root.join(script));
            return Some(command);
        }
    }
    Some(command(program, env))
}

pub fn expand(path: &str, home: &str) -> PathBuf {
    match path.strip_prefix('~') {
        Some("") => home.into(),
        Some(rest) if rest.starts_with(['/', std::path::MAIN_SEPARATOR]) => Path::new(home).join(&rest[1..]),
        _ => path.into(),
    }
}

/// Folder konfigurasi pi, biasanya `~/.pi/agent`.
pub fn agent_dir(env: &Env) -> Result<PathBuf, String> {
    let home = env.get("HOME").ok_or("HOME tidak diketahui")?;
    Ok(match env.get("PI_CODING_AGENT_DIR").filter(|dir| !dir.is_empty()) {
        Some(dir) => expand(dir, home),
        None => Path::new(home).join(".pi/agent"),
    })
}

/// Folder sesi pi: variabel lingkungan, lalu `sessionDir` di settings.json, lalu bawaan.
pub fn session_dir(env: &Env) -> Result<PathBuf, String> {
    let agent = agent_dir(env)?;
    let configured = env.get("PI_CODING_AGENT_SESSION_DIR").filter(|dir| !dir.is_empty()).cloned().or_else(|| {
        let text = std::fs::read_to_string(agent.join("settings.json")).ok()?;
        let settings: serde_json::Value = serde_json::from_str(&text).ok()?;
        settings["sessionDir"].as_str().map(str::to_string)
    });
    Ok(match configured {
        Some(dir) => expand(&dir, &env["HOME"]),
        None => agent.join("sessions"),
    })
}

/// Folder paket npm pi, dilacak dari symlink `pi` di PATH.
pub fn pi_package_dir(pi: &Path) -> Option<PathBuf> {
    let real = dunce::canonicalize(pi).ok()?;
    let mut places: Vec<PathBuf> = real.ancestors().map(Path::to_path_buf).collect();
    // Di Windows `pi.cmd` bukan symlink: paketnya di `node_modules` di sebelahnya.
    if cfg!(windows) {
        let near = |folder: &Path| folder.join("@earendil-works").join("pi-coding-agent");
        places.extend(real.parent().map(|dir| near(&dir.join("node_modules"))));
        places.extend(real.parent().and_then(Path::parent).map(near));
    }
    places
        .into_iter()
        .find(|dir| {
            dir.join("dist/index.js").is_file()
                && std::fs::read_to_string(dir.join("package.json"))
                    .is_ok_and(|text| text.contains("\"@earendil-works/pi-coding-agent\""))
        })
}

/// Nama tampilan pemilik akun komputer, atau nama login-nya.
pub fn user_name(env: &Env) -> String {
    let home = env.get("HOME").and_then(|home| home.rsplit(['/', '\\']).next().map(String::from));
    let login = env.get("USER").or_else(|| env.get("USERNAME")).or_else(|| env.get("LOGNAME")).cloned().or(home).unwrap_or_default();
    let full = std::fs::read_to_string("/etc/passwd").ok().and_then(|text| {
        let line = text.lines().find(|line| line.split(':').next() == Some(&login))?;
        let name = line.split(':').nth(4)?.split(',').next()?.split_whitespace().next()?;
        Some(name.to_string())
    });
    let name = full.unwrap_or(login);
    let mut chars = name.chars();
    chars.next().map(|first| first.to_uppercase().chain(chars).collect()).unwrap_or_default()
}

/// AppImage menunjuk LD_LIBRARY_PATH dan sejenisnya ke pustaka bawaannya. Itu hanya untuk aplikasi ini;
/// program di komputer pengguna (gio, git, node, browser) bisa gagal jalan bila ikut memakainya.
#[cfg(unix)]
fn without_appimage(mut env: Env) -> Env {
    let Some(root) = env.get("APPDIR").filter(|dir| !dir.is_empty()).cloned() else {
        return env;
    };
    for name in ["APPDIR", "APPIMAGE", "ARGV0", "OWD", "GTK_THEME", "GST_REGISTRY_REUSE_PLUGIN_SCANNER"] {
        env.remove(name);
    }
    env.retain(|_, value| {
        if !value.contains(&root) {
            return true;
        }
        let kept: Vec<&str> = value.split(':').filter(|part| !part.is_empty() && !part.starts_with(&root)).collect();
        *value = kept.join(":");
        !value.is_empty()
    });
    env
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[test]
    fn appimage_paths_stay_inside_the_app() {
        let vars = [
            ("APPDIR", "/tmp/.mount_x"),
            ("LD_LIBRARY_PATH", "/tmp/.mount_x/usr/lib/:/tmp/.mount_x/lib/:"),
            ("PATH", "/tmp/.mount_x/usr/bin/:/usr/bin"),
            ("GIO_MODULE_DIR", "/tmp/.mount_x//usr/lib/gio/modules"),
            ("HOME", "/home/a"),
        ];
        let env = without_appimage(vars.map(|(k, v)| (k.to_string(), v.to_string())).into());
        assert_eq!(env.len(), 2);
        assert_eq!((env["PATH"].as_str(), env["HOME"].as_str()), ("/usr/bin", "/home/a"));
    }

    #[test]
    fn parses_env_after_marker_and_keeps_newlines() {
        let env = parse_env(b"halo dari bashrc\n__PI_GUI_ENV__PATH=/a:/b\0MULTI=x\ny=z\0");
        assert_eq!(env["PATH"], "/a:/b");
        assert_eq!(env["MULTI"], "x\ny=z");
        assert_eq!(env.len(), 2);
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn finds_programs_and_shows_paths() {
        let env = load_shell_env();
        assert!(env.contains_key("PATH") && env.contains_key("HOME"));
        assert!(find_program(&env, "cmd").is_some());
        assert_eq!(shown(Path::new(r"C:\a\b.txt")), "C:/a/b.txt");
        assert_eq!(expand(r"~\a", "C:/Users/x"), Path::new("C:/Users/x/a"));
    }
}
