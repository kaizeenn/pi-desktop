//! Terminal sungguhan di Windows: PowerShell di dalam ConPTY, seperti di Windows Terminal.
use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{mpsc, Arc, Condvar, Mutex};
use std::time::Duration;

use crate::env::{find_program, Env};

/// Keluaran yang boleh dikirim sebelum tampilan selesai menggambarnya.
const AHEAD: usize = 256 * 1024;

#[derive(Default)]
struct Flow {
    /// Byte yang sudah dikirim tetapi belum digambar, dan apakah terminalnya sudah ditutup.
    state: Mutex<(usize, bool)>,
    changed: Condvar,
}

pub struct Terminal {
    /// Dibuang berarti ConPTY ditutup, dan Windows mengakhiri semua program di dalamnya.
    master: Mutex<Box<dyn MasterPty + Send>>,
    shell: Mutex<Box<dyn ChildKiller + Send + Sync>>,
    input: mpsc::Sender<String>,
    flow: Arc<Flow>,
}

impl Terminal {
    pub fn open(
        cwd: &Path,
        (cols, rows): (u16, u16),
        env: &Env,
        on_text: impl Fn(String, usize) + Send + 'static,
        on_exit: impl FnOnce(i32) + Send + 'static,
    ) -> Result<Self, String> {
        let failed = |e: &dyn std::fmt::Display| format!("Gagal membuka terminal: {e}");
        let pair = native_pty_system().openpty(size(cols, rows)).map_err(|e| failed(&e))?;
        let mut command = CommandBuilder::new(shell_of(env));
        command.env_clear();
        for (name, value) in env {
            command.env(name, value);
        }
        command.env("TERM_PROGRAM", "pi-desktop");
        command.env("COLORTERM", "truecolor");
        let home = env.get("HOME").map(PathBuf::from).unwrap_or_default();
        command.cwd(if cwd.is_dir() { PathBuf::from(cwd.to_string_lossy().replace('/', "\\")) } else { home });
        let mut child = pair.slave.spawn_command(command).map_err(|e| failed(&e))?;
        drop(pair.slave);
        let mut source = pair.master.try_clone_reader().map_err(|e| failed(&e))?;
        let mut writer = pair.master.take_writer().map_err(|e| failed(&e))?;

        let (input, typed) = mpsc::channel::<String>();
        std::thread::spawn(move || {
            for text in typed {
                if writer.write_all(text.as_bytes()).and_then(|_| writer.flush()).is_err() {
                    break;
                }
            }
        });
        let flow = Arc::new(Flow::default());
        let pace = flow.clone();
        std::thread::spawn(move || {
            let mut pending = Vec::new();
            let mut chunk = [0u8; 32 * 1024];
            while let Ok(count) = source.read(&mut chunk) {
                if count == 0 {
                    break;
                }
                // Sudah ditutup: habiskan saja. Penutupan ConPTY menunggu keluarannya selesai dibaca.
                if pace.state.lock().unwrap().1 {
                    continue;
                }
                pending.extend_from_slice(&chunk[..count]);
                let end = match std::str::from_utf8(&pending) {
                    Err(e) if e.error_len().is_none() => e.valid_up_to(),
                    _ => pending.len(),
                };
                if end == 0 {
                    continue;
                }
                on_text(String::from_utf8_lossy(&pending[..end]).into_owned(), end);
                pending.drain(..end);
                let mut state = pace.state.lock().unwrap();
                state.0 += end;
                drop(pace.changed.wait_while(state, |(ahead, closed)| *ahead > AHEAD && !*closed));
            }
        });
        let shell = child.clone_killer();
        let ended = flow.clone();
        std::thread::spawn(move || {
            let code = child.wait().map_or(-1, |status| status.exit_code() as i32);
            // Beri waktu keluaran terakhirnya sampai.
            std::thread::sleep(Duration::from_millis(200));
            ended.state.lock().unwrap().1 = true;
            ended.changed.notify_all();
            on_exit(code);
        });
        Ok(Self { master: Mutex::new(pair.master), shell: Mutex::new(shell), input, flow })
    }

    pub fn write(&self, text: String) {
        let _ = self.input.send(text);
    }

    pub fn resize(&self, cols: u16, rows: u16) {
        let _ = self.master.lock().unwrap().resize(size(cols, rows));
    }

    /// Tampilan sudah menggambar sebanyak `size` byte.
    pub fn drawn(&self, size: usize) {
        let mut state = self.flow.state.lock().unwrap();
        state.0 = state.0.saturating_sub(size);
        self.flow.changed.notify_all();
    }
}

impl Drop for Terminal {
    fn drop(&mut self) {
        let ended = std::mem::replace(&mut self.flow.state.lock().unwrap().1, true);
        self.flow.changed.notify_all();
        if !ended {
            let _ = self.shell.lock().unwrap().kill();
        }
    }
}

fn shell_of(env: &Env) -> PathBuf {
    ["pwsh", "powershell"].iter().find_map(|name| find_program(env, name)).or_else(|| env.get("ComSpec").map(PathBuf::from)).unwrap_or("cmd.exe".into())
}

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize { rows: rows.max(1), cols: cols.max(1), pixel_width: 0, pixel_height: 0 }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn runs_a_shell_and_reports_its_end() {
        let (tx, text) = mpsc::channel();
        let (exit, code) = mpsc::channel();
        crate::os::start();
        let env = crate::env::load_shell_env();
        let dir = tempfile::tempdir().unwrap();
        let terminal = Terminal::open(dir.path(), (90, 30), &env, move |t, n| drop(tx.send((t, n))), move |c| exit.send(c).unwrap_or(())).unwrap();
        // ConPTY menanyakan letak kursor dulu; xterm di tampilan menjawabnya sendiri.
        terminal.write("\x1b[1;1R".into());
        terminal.write("echo \"jadi-$(40+2)-é\"\r".into());
        let shows = |wanted: &str| {
            let mut seen = String::new();
            while !seen.contains(wanted) {
                let (text, size) = text.recv_timeout(Duration::from_secs(30)).unwrap_or_else(|_| panic!("tidak muncul: {seen}"));
                terminal.drawn(size);
                seen.push_str(&text);
            }
        };
        shows("jadi-42-é");
        terminal.write("echo mulai-$(1+1); sleep 100\r".into());
        shows("mulai-2");
        std::thread::sleep(Duration::from_millis(500));
        terminal.write("\x03".into());
        // Windows membuang ketikan yang datang bersamaan dengan Ctrl+C.
        std::thread::sleep(Duration::from_millis(800));
        terminal.write("echo lanjut-$(1+2)\r".into());
        shows("lanjut-3");
        terminal.write("exit 7\r".into());
        assert_eq!(code.recv_timeout(Duration::from_secs(20)), Ok(7));
    }
}
