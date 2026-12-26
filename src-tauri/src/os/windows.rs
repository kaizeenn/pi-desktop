//! Yang berbeda di tiap sistem operasi: bagian Windows.
use crate::env::{command, Env};
use crate::{clean_up, may_reload, Result};
use std::path::{Path, PathBuf};
use tauri::Manager;
use tauri_winrt_notification::Toast;
use webview2_com::Microsoft::Web::WebView2::Win32::{COREWEBVIEW2_PROCESS_FAILED_KIND, COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED};
use webview2_com::ProcessFailedEventHandler;

const IDENTIFIER: &str = "dev.pigui.desktop";

/// Bila aplikasi dibuka oleh program yang mengabaikan Ctrl+C, sikap itu menurun sampai ke isi terminal. Kembalikan ke biasa.
pub fn start() {
    // SAFETY: hanya mengubah satu bendera proses ini.
    let _ = unsafe { windows::Win32::System::Console::SetConsoleCtrlHandler(None, false) };
}

/// Tampilan digambar CPU, tanpa GPU. WebView2 mengurusnya sendiri.
pub fn software() -> bool {
    false
}

/// Buka alamat atau file dengan aplikasi bawaan komputer.
pub fn open(target: &str, env: &Env) -> std::io::Result<()> {
    // Di Windows, "membuka" program berarti menjalankannya. Tunjukkan saja tempatnya.
    let end = Path::new(target).extension().unwrap_or_default().to_string_lossy().to_uppercase();
    let runs = env.get("PATHEXT").into_iter().flat_map(|list| list.split(';')).chain([".LNK", ".URL", ".MSI", ".PS1", ".REG", ".SCR", ".HTA", ".PIF", ".APPREF-MS"]);
    if !target.contains("://") && !end.is_empty() && runs.map(|e| e.trim_start_matches('.').to_uppercase()).any(|e| e == end) {
        use std::os::windows::process::CommandExt;
        return command("explorer", env).raw_arg(format!("/select,\"{}\"", target.replace('/', "\\"))).spawn().map(drop);
    }
    open::that_detached(if target.contains("://") { target.to_string() } else { target.replace('/', "\\") })
}

/// LibreOffice tidak menaruh dirinya di PATH.
pub fn office() -> Option<PathBuf> {
    ["ProgramFiles", "ProgramFiles(x86)"].iter().filter_map(std::env::var_os).map(|dir| Path::new(&dir).join(r"LibreOffice\program\soffice.exe")).find(|path| path.is_file())
}

pub fn trash(_: &Env, paths: Vec<PathBuf>) -> Result<()> {
    let paths = paths.iter().map(|path| path.to_string_lossy().replace('/', "\\"));
    trash::delete_all(paths).map_err(|e| format!("Gagal memindahkan ke tempat sampah: {e}"))
}

/// Nama pengirimnya didaftarkan oleh pintasan di Start Menu yang dibuat installer.
pub fn notify(title: &str, body: &str) -> Result<()> {
    Toast::new(IDENTIFIER).title(title).text1(body).sound(None).show().map_err(|e| format!("Notifikasi desktop tidak tersedia: {e}"))
}

/// Bila proses tampilan mati, jendelanya kosong selamanya. Bereskan yang ditinggalkannya lalu muat ulang.
pub fn recover(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    let (handle, main) = (window.app_handle().clone(), window.clone());
    window.with_webview(move |view| {
        let last = std::cell::Cell::new((0u32, std::time::Instant::now()));
        let failed = ProcessFailedEventHandler::create(Box::new(move |_, args| {
            let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
            if let Some(args) = args {
                // SAFETY: argumennya hidup selama penangan ini berjalan.
                unsafe { args.ProcessFailedKind(&mut kind)? };
            }
            if kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED && may_reload(&last) {
                let (wait, handle, main) = (clean_up(&handle), handle.clone(), main.clone());
                std::thread::spawn(move || {
                    let _ = wait.recv();
                    let _ = handle.run_on_main_thread(move || drop(main.reload()));
                });
            }
            Ok(())
        }));
        // SAFETY: dipanggil di thread jendela, tempat WebView2 hidup.
        unsafe {
            if let Ok(core) = view.controller().CoreWebView2() {
                let _ = core.add_ProcessFailed(&failed, &mut 0);
            }
        }
    })
}
