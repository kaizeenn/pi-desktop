//! Terminal sungguhan: shell pengguna di dalam pseudo-terminal, seperti di aplikasi terminal biasa.
use std::fs::File;
use std::io::{Read, Write};
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
use std::os::unix::process::{CommandExt, ExitStatusExt};
use std::path::Path;
use std::process::Command;
use std::sync::{mpsc, Arc, Condvar, Mutex};
use std::time::Duration;

use crate::env::Env;

/// Keluaran yang boleh dikirim sebelum tampilan selesai menggambarnya. Tanpa batas ini,
/// perintah seperti `yes` membanjiri jendela sampai Ctrl+C pun tidak terasa.
const AHEAD: usize = 256 * 1024;

#[derive(Default)]
struct Flow {
    /// Byte yang sudah dikirim tetapi belum digambar, dan apakah terminalnya sudah ditutup.
    state: Mutex<(usize, bool)>,
    changed: Condvar,
}

pub struct Terminal {
    master: Arc<File>,
    shell: i32,
    /// Ditulis oleh thread sendiri, karena program yang tidak membaca bisa membuat penulisan menunggu.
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
        let failed = |e: std::io::Error| format!("Gagal membuka terminal: {e}");
        let size = winsize(cols, rows);
        let (mut master, mut slave) = (-1, -1);
        if unsafe { libc::openpty(&mut master, &mut slave, std::ptr::null_mut(), std::ptr::null(), &size) } != 0 {
            return Err(failed(std::io::Error::last_os_error()));
        }
        let (master, slave) = unsafe { (File::from_raw_fd(master), OwnedFd::from_raw_fd(slave)) };
        for fd in [master.as_raw_fd(), slave.as_raw_fd()] {
            unsafe { libc::fcntl(fd, libc::F_SETFD, libc::FD_CLOEXEC) };
        }
        let home = env.get("HOME").map(String::as_str).unwrap_or("/");
        let mut command = Command::new(shell_of(env));
        command
            .current_dir(if cwd.is_dir() { cwd } else { Path::new(home) })
            .env_clear()
            .envs(env)
            .env("TERM", "xterm-256color")
            .env("COLORTERM", "truecolor")
            .env("TERM_PROGRAM", "pi-desktop")
            .env_remove("PWD")
            .env_remove("OLDPWD")
            .stdin(slave.try_clone().map_err(failed)?)
            .stdout(slave.try_clone().map_err(failed)?)
            .stderr(slave);
        // Tanpa locale, shell membaca huruf beraksen sebagai tombol perintah.
        if !["LC_ALL", "LC_CTYPE", "LANG"].iter().any(|name| env.get(*name).is_some_and(|v| !v.is_empty())) {
            command.env("LANG", "C.UTF-8");
        }
        // Sesi baru dengan pty ini sebagai terminal pengendali: Ctrl+C, Ctrl+Z, dan sudo bekerja.
        unsafe {
            command.pre_exec(|| {
                if libc::setsid() < 0 || libc::ioctl(0, libc::TIOCSCTTY, 0) < 0 {
                    return Err(std::io::Error::last_os_error());
                }
                Ok(())
            });
        }
        let mut child = command.spawn().map_err(failed)?;
        // `command` masih memegang sisi shell dari pty; selama itu akhir keluaran tidak pernah terbaca.
        drop(command);

        let master = Arc::new(master);
        let flow = Arc::new(Flow::default());
        let (input, typed) = mpsc::channel::<String>();
        let writer = master.clone();
        std::thread::spawn(move || {
            for text in typed {
                if (&*writer).write_all(text.as_bytes()).is_err() {
                    break;
                }
            }
        });
        let (done, drained) = mpsc::channel::<()>();
        let (reader, pace) = (master.clone(), flow.clone());
        std::thread::spawn(move || {
            stream(&reader, |text, size| {
                on_text(text, size);
                let mut state = pace.state.lock().unwrap();
                state.0 += size;
                let state = pace.changed.wait_while(state, |(ahead, closed)| *ahead > AHEAD && !*closed);
                // Sudah ditutup: berhenti membaca, jangan teruskan keluaran program latar yang tersisa.
                !state.unwrap().1
            });
            drop(done);
        });
        let shell = child.id() as i32;
        let ended = flow.clone();
        std::thread::spawn(move || {
            let code = child.wait().map(|s| s.code().unwrap_or(128 + s.signal().unwrap_or(0))).unwrap_or(-1);
            // Program latar bisa tetap memegang terminal setelah shell selesai, jadi jangan ditunggu selamanya.
            let _ = drained.recv_timeout(Duration::from_millis(300));
            ended.state.lock().unwrap().1 = true;
            ended.changed.notify_all();
            on_exit(code);
        });
        Ok(Self { master, shell, input, flow })
    }

    pub fn write(&self, text: String) {
        let _ = self.input.send(text);
    }

    pub fn resize(&self, cols: u16, rows: u16) {
        unsafe { libc::ioctl(self.master.as_raw_fd(), libc::TIOCSWINSZ, &winsize(cols, rows)) };
    }

    /// Tampilan sudah menggambar sebanyak `size` byte.
    pub fn drawn(&self, size: usize) {
        let mut state = self.flow.state.lock().unwrap();
        state.0 = state.0.saturating_sub(size);
        self.flow.changed.notify_all();
    }

    fn hang_up(&self) {
        // Sama seperti menutup jendela terminal: program di depan dan shell-nya mendapat SIGHUP.
        let front = unsafe { libc::tcgetpgrp(self.master.as_raw_fd()) };
        // Shell lebih dulu: ia yang meneruskan SIGHUP ke program latarnya, dan bisa keburu keluar bila program di depan mati duluan.
        for group in [self.shell, front] {
            if group > 1 {
                unsafe { libc::kill(-group, libc::SIGHUP) };
                unsafe { libc::kill(-group, libc::SIGCONT) };
            }
        }
    }
}

/// Dibuang saat ditutup pengguna, saat shell selesai, dan saat aplikasi keluar.
impl Drop for Terminal {
    fn drop(&mut self) {
        let ended = std::mem::replace(&mut self.flow.state.lock().unwrap().1, true);
        self.flow.changed.notify_all();
        // Nomor proses shell yang sudah selesai bisa dipakai program lain, jadi jangan dikirimi sinyal.
        if !ended {
            self.hang_up();
        }
    }
}

pub fn shell_of(env: &Env) -> &str {
    env.get("SHELL").map(String::as_str).filter(|s| Path::new(s).is_file()).unwrap_or("/bin/sh")
}

fn winsize(cols: u16, rows: u16) -> libc::winsize {
    libc::winsize { ws_row: rows.max(1), ws_col: cols.max(1), ws_xpixel: 0, ws_ypixel: 0 }
}

/// Teruskan keluaran per potongan tanpa memotong karakter UTF-8 di tengah, sampai semua pemegang pty selesai.
fn stream(source: &File, mut on_text: impl FnMut(String, usize) -> bool) {
    let mut pending = Vec::new();
    let mut chunk = [0u8; 8192];
    loop {
        match (&*source).read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => pending.extend_from_slice(&chunk[..n]),
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => break, // EIO: tidak ada lagi yang membuka sisi lainnya
        }
        // Gabungkan keluaran deras supaya tidak menjadi ribuan pesan kecil.
        if pending.len() < 64 * 1024 && more(source, if pending.len() > 2048 { 3 } else { 0 }) {
            continue;
        }
        let end = match std::str::from_utf8(&pending) {
            Err(e) if e.error_len().is_none() => e.valid_up_to(),
            _ => pending.len(),
        };
        if end > 0 {
            if !on_text(String::from_utf8_lossy(&pending[..end]).into_owned(), end) {
                return;
            }
            pending.drain(..end);
        }
    }
    if !pending.is_empty() {
        on_text(String::from_utf8_lossy(&pending).into_owned(), pending.len());
    }
}

fn more(source: &File, wait_ms: i32) -> bool {
    let mut poll = libc::pollfd { fd: source.as_raw_fd(), events: libc::POLLIN, revents: 0 };
    unsafe { libc::poll(&mut poll, 1, wait_ms) > 0 && poll.revents & libc::POLLIN != 0 }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;

    struct Run {
        terminal: Terminal,
        text: mpsc::Receiver<(String, usize)>,
        code: mpsc::Receiver<i32>,
        seen: String,
    }
    fn start(cwd: &Path) -> Run {
        let env: Env = [("PATH", "/usr/bin:/bin"), ("SHELL", "/bin/bash"), ("HOME", "/")]
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .into();
        let (tx, text) = mpsc::channel();
        let (exit, code) = mpsc::channel();
        let terminal = Terminal::open(
            cwd,
            (91, 27),
            &env,
            move |text, size| drop(tx.send((text, size))),
            move |code| exit.send(code).unwrap_or(()),
        )
        .unwrap();
        Run { terminal, text, code, seen: String::new() }
    }
    impl Run {
        fn say(&self, line: &str) {
            self.terminal.write(format!("{line}\n"));
        }
        fn see(&mut self, want: &str) {
            while !self.seen.contains(want) {
                match self.text.recv_timeout(Duration::from_secs(5)) {
                    Ok((text, size)) => {
                        self.terminal.drawn(size);
                        self.seen.push_str(&text);
                    }
                    Err(_) => panic!("tidak muncul: {want}\n{}", self.seen),
                }
            }
        }
    }

    #[test]
    fn is_a_real_terminal_that_keeps_its_state() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("dalam")).unwrap();
        let mut run = start(dir.path());
        run.say("cd dalam; test -t 0 && test -t 1 && echo tty-$((40+2))");
        run.see("tty-42");
        run.say("echo [$(pwd)] [$(stty size)] é✓");
        run.see("/dalam] [27 91] é✓");
        run.terminal.resize(120, 40);
        run.say("stty size");
        run.see("40 120");
        run.say("exit 7");
        assert_eq!(run.code.recv_timeout(Duration::from_secs(5)), Ok(7));
    }

    #[test]
    fn ctrl_c_interrupts_only_the_program() {
        let mut run = start(Path::new("/"));
        run.say("sleep 50; echo lanjut-$((1+1))");
        std::thread::sleep(Duration::from_millis(300));
        run.terminal.write("\x03".into());
        run.say("echo masih-$((3+4))");
        run.see("masih-7");
        assert!(!run.seen.contains("lanjut-2"));
    }

    #[test]
    fn floods_wait_for_the_screen() {
        let mut run = start(Path::new("/"));
        run.say("yes");
        std::thread::sleep(Duration::from_millis(600));
        let ahead = run.terminal.flow.state.lock().unwrap().0;
        assert!(ahead > AHEAD && ahead < AHEAD + 128 * 1024, "{ahead}");
        run.terminal.write("\x03".into());
        run.say("echo beres-$((5+5))");
        run.see("beres-10");
    }

    #[test]
    fn closing_stops_what_runs_inside() {
        let mut run = start(Path::new("/"));
        run.say("sleep 61 & echo pid-$!-; sleep 62");
        run.see("-\r\n");
        run.see("pid-");
        let pid: i32 = run.seen.split("pid-").last().unwrap().split('-').next().unwrap().parse().unwrap();
        let Run { terminal, code, .. } = run;
        drop(terminal);
        assert!(code.recv_timeout(Duration::from_secs(5)).is_ok());
        let end = Instant::now() + Duration::from_secs(3);
        while unsafe { libc::kill(pid, 0) } == 0 && Instant::now() < end {
            // Tanpa init di wadah uji, anak yang sudah mati bisa tersisa sebagai zombie.
            if std::fs::read_to_string(format!("/proc/{pid}/stat")).is_ok_and(|s| s.contains(") Z ")) {
                return;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        assert!(Instant::now() < end, "proses latar masih hidup");
    }
}
