//! Yang berbeda di tiap sistem operasi: bagian Linux.
use crate::env::{command, Env};
use crate::{clean_up, graphics, may_reload, Result};
use std::collections::HashMap;
use std::path::PathBuf;
use std::process::Stdio;
use tauri::Manager;

/// Dipanggil paling awal.
pub fn start() {
    graphics::choose();
}

/// Tampilan digambar CPU, tanpa GPU.
pub fn software() -> bool {
    graphics::software()
}

/// Buka alamat atau file dengan aplikasi bawaan komputer.
pub fn open(target: &str, env: &Env) -> std::io::Result<()> {
    let mut child = command("xdg-open", env).arg(target).stdin(Stdio::null()).spawn()?;
    std::thread::spawn(move || child.wait());
    Ok(())
}

/// LibreOffice yang tidak ada di PATH.
pub fn office() -> Option<PathBuf> {
    None
}

pub fn trash(env: &Env, paths: Vec<PathBuf>) -> Result<()> {
    let output = command("gio", env)
        .args(["trash", "--"])
        .args(paths)
        .output()
        .map_err(|e| format!("Gagal memindahkan ke tempat sampah: {e}"))?;
    if output.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).trim().to_string())
    }
}

/// Lewat D-Bus.
pub fn notify(title: &str, body: &str) -> Result<()> {
    let bus = zbus::blocking::Connection::session().map_err(|e| e.to_string())?;
    let hints: HashMap<&str, zbus::zvariant::Value> =
        [("desktop-entry", "pi-desktop".into()), ("suppress-sound", true.into())].into();
    bus.call_method(
        Some("org.freedesktop.Notifications"),
        "/org/freedesktop/Notifications",
        Some("org.freedesktop.Notifications"),
        "Notify",
        &("Pi Desktop", 0u32, "pi-desktop", title, body, Vec::<&str>::new(), hints, -1i32),
    )
    .map(|_| ())
    .map_err(|e| format!("Notifikasi desktop tidak tersedia: {e}"))
}

/// Bila proses tampilan mati, jendelanya membeku selamanya. Bereskan yang ditinggalkannya lalu muat ulang.
pub fn recover(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    use webkit2gtk::WebViewExt;
    let handle = window.app_handle().clone();
    window.with_webview(move |view| {
        let last = std::cell::Cell::new((0u32, std::time::Instant::now()));
        view.inner().connect_web_process_terminated(move |view, _| {
            if !may_reload(&last) {
                return;
            }
            graphics::distrust();
            let (wait, view) = (clean_up(&handle), view.clone());
            gtk::glib::timeout_add_local(std::time::Duration::from_millis(50), move || {
                if wait.try_recv() == Err(std::sync::mpsc::TryRecvError::Empty) {
                    return gtk::glib::ControlFlow::Continue;
                }
                view.reload();
                gtk::glib::ControlFlow::Break
            });
        });
    })
}
