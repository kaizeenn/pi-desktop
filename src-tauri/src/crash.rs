//! Catatan saat aplikasi berhenti mendadak, supaya penyebabnya bisa dilihat setelahnya.
use std::fs::File;
use std::os::fd::{AsRawFd, IntoRawFd};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicI32, Ordering};

const MARK: &str = "=== Pi Desktop berhenti: sinyal ";
static LOG: AtomicI32 = AtomicI32::new(2);

/// Catatan dari pembukaan sebelumnya, bila berakhir dengan crash.
pub fn last_log(data: &Path) -> Option<String> {
    let log = std::fs::read(data.join("app.log")).ok()?;
    Some(String::from_utf8_lossy(&log).into_owned()).filter(|log| is_crash(log))
}

/// Mulai mencatat. Hasilnya jalur catatan sebelumnya, bila yang terakhir memang berakhir dengan crash.
pub fn watch(data: &Path) -> Option<PathBuf> {
    let (now, before) = (data.join("app.log"), data.join("crash.log"));
    let crashed = last_log(data).is_some() && std::fs::rename(&now, &before).is_ok();
    if let Ok(file) = File::create(&now) {
        // Dari terminal, pesannya tetap ke terminal. Dari menu aplikasi, pesan GTK dan WebKit ikut dicatat.
        for out in [1, 2] {
            // SAFETY: hanya mengganti tujuan keluaran proses ini.
            unsafe {
                if libc::isatty(out) == 0 {
                    libc::dup2(file.as_raw_fd(), out);
                }
            }
        }
        LOG.store(file.into_raw_fd(), Ordering::Relaxed);
    }
    // SAFETY: penangannya hanya memakai panggilan yang aman di dalam sinyal.
    unsafe {
        // Panggilan pertama memuat pustaka; jangan sampai terjadi di dalam penangan.
        libc::backtrace([std::ptr::null_mut(); 1].as_mut_ptr(), 1);
        for signal in [libc::SIGSEGV, libc::SIGABRT, libc::SIGBUS, libc::SIGILL, libc::SIGFPE, libc::SIGTRAP] {
            let mut action: libc::sigaction = std::mem::zeroed();
            action.sa_sigaction = on_signal as *const () as usize;
            action.sa_flags = libc::SA_ONSTACK | libc::SA_RESETHAND;
            libc::sigaction(signal, &action, std::ptr::null_mut());
        }
    }
    crashed.then_some(before)
}

/// GDK menutup aplikasi tanpa sinyal bila sambungan ke layar putus.
fn is_crash(log: &str) -> bool {
    log.contains(MARK) || log.contains("dispatching to Wayland display") || log.contains("X Window System error") || log.contains("Lost connection to Wayland")
}

extern "C" fn on_signal(signal: i32) {
    let log = LOG.load(Ordering::Relaxed);
    let digits = [b'0' + (signal / 10 % 10) as u8, b'0' + (signal % 10) as u8, b'\n'];
    // SAFETY: write, backtrace, dan raise boleh dipanggil dari penangan sinyal.
    unsafe {
        for part in [b"\n", MARK.as_bytes(), &digits] {
            libc::write(log, part.as_ptr().cast(), part.len());
        }
        let mut frames = [std::ptr::null_mut(); 64];
        let count = libc::backtrace(frames.as_mut_ptr(), 64);
        libc::backtrace_symbols_fd(frames.as_ptr(), count, log);
        // Lewat WebKit penangan ini bisa dipanggil tanpa SA_RESETHAND; jangan sampai kembali ke sini.
        libc::signal(signal, libc::SIG_DFL);
        libc::raise(signal);
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn tells_crashes_from_ordinary_messages() {
        assert!(super::is_crash("x\n=== Pi Desktop berhenti: sinyal 11\n./pi-desktop(+0x1)"));
        assert!(super::is_crash("Gdk-Message: 10:00:00: Error 71 (Protocol error) dispatching to Wayland display."));
        assert!(!super::is_crash("Gtk-WARNING: Failed to load module\nError reading events"));
    }
}
