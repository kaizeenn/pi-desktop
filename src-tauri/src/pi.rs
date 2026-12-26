//! Satu proses `pi --mode rpc` beserta pencocokan perintah dan jawabannya.
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::sync::oneshot;

type Reply = Result<Value, String>;

pub enum Event {
    Record(Value),
    Exit(String),
}

pub struct Pi {
    child: Mutex<Child>,
    stdin: Mutex<Option<ChildStdin>>,
    /// `None` berarti proses sudah berakhir.
    pending: Mutex<Option<HashMap<String, oneshot::Sender<Reply>>>>,
    next_id: AtomicU64,
    stopping: AtomicBool,
}

impl Pi {
    pub fn spawn(
        mut command: Command,
        gate: &Path,
        cwd: &Path,
        session: Option<&str>,
        on_event: impl Fn(&Arc<Pi>, Event) + Send + 'static,
    ) -> Result<Arc<Pi>, String> {
        command.args(["--mode", "rpc", "-e"]).arg(gate);
        if let Some(session) = session {
            command.args(["--session", session]);
        }
        let mut child = command
            .current_dir(cwd)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("Gagal menjalankan pi: {e}"))?;
        let stdout = child.stdout.take().unwrap();
        let stderr = child.stderr.take().unwrap();
        let stdin = child.stdin.take();

        let pi = Arc::new(Pi {
            child: Mutex::new(child),
            stdin: Mutex::new(stdin),
            pending: Mutex::new(Some(HashMap::new())),
            next_id: AtomicU64::new(0),
            stopping: AtomicBool::new(false),
        });

        let errors = std::thread::spawn(move || tail(stderr));
        let reader = pi.clone();
        std::thread::spawn(move || {
            read_records(stdout, |record| {
                if let Some(record) = reader.settle(record) {
                    if !reader.stopping.load(Ordering::SeqCst) {
                        on_event(&reader, Event::Record(record));
                    }
                }
            });
            let mut message = errors.join().unwrap_or_default().trim().to_string();
            if message.is_empty() {
                message = "pi berhenti tanpa pesan".into();
            }
            for (_, reply) in reader.pending.lock().unwrap().take().unwrap_or_default() {
                let _ = reply.send(Err(message.clone()));
            }
            if !reader.stopping.load(Ordering::SeqCst) {
                let _ = reader.child.lock().unwrap().wait();
                on_event(&reader, Event::Exit(message));
            }
        });
        Ok(pi)
    }

    /// Teruskan jawaban perintah ke penunggunya; kembalikan record selain itu.
    fn settle(&self, record: Value) -> Option<Value> {
        if record["type"] != "response" {
            return Some(record);
        }
        let id = record["id"].as_str()?;
        let reply = self.pending.lock().unwrap().as_mut()?.remove(id)?;
        let _ = reply.send(if record["success"] == true {
            Ok(record["data"].clone())
        } else {
            Err(record["error"].as_str().unwrap_or("Perintah gagal").to_string())
        });
        None
    }

    pub fn write(&self, record: &Value) -> Result<(), String> {
        let mut guard = self.stdin.lock().unwrap();
        let stdin = guard.as_mut().ok_or("pi tidak sedang berjalan")?;
        let mut line = record.to_string();
        line.push('\n');
        stdin.write_all(line.as_bytes()).map_err(|e| e.to_string())
    }

    pub async fn request(&self, mut command: Value) -> Reply {
        let id = format!("gui-{}", self.next_id.fetch_add(1, Ordering::Relaxed));
        command["id"] = json!(id);
        let (tx, rx) = oneshot::channel();
        match self.pending.lock().unwrap().as_mut() {
            Some(pending) => pending.insert(id, tx),
            None => return Err("pi tidak sedang berjalan".into()),
        };
        self.write(&command)?;
        rx.await.map_err(|_| "pi berhenti".to_string())?
    }

    /// Tutup dengan rapi; paksa berhenti bila lewat 4 detik.
    pub fn stop(&self) {
        self.stopping.store(true, Ordering::SeqCst);
        self.stdin.lock().unwrap().take();
        let mut child = self.child.lock().unwrap();
        if matches!(child.try_wait(), Ok(Some(_))) {
            return;
        }
        // Di Windows cukup masukannya yang ditutup; pi berhenti sendiri.
        #[cfg(unix)]
        unsafe {
            libc::kill(child.id() as i32, libc::SIGTERM);
        }
        let deadline = Instant::now() + Duration::from_secs(4);
        while Instant::now() < deadline {
            if matches!(child.try_wait(), Ok(Some(_))) {
                return;
            }
            std::thread::sleep(Duration::from_millis(25));
        }
        let _ = child.kill();
        let _ = child.wait();
    }
}

/// Baca JSONL. Record hanya dipisah oleh LF; U+2028/U+2029 sah di dalam string.
pub fn read_records(source: impl Read, mut on_record: impl FnMut(Value)) {
    let mut reader = BufReader::new(source);
    let mut line = Vec::new();
    while matches!(reader.read_until(b'\n', &mut line), Ok(n) if n > 0) {
        if let Ok(record) = serde_json::from_slice(&line) {
            on_record(record);
        }
        line.clear();
    }
}

/// Habiskan stream sambil menyimpan bagian akhirnya saja.
pub fn tail(mut source: impl Read) -> String {
    let mut kept = Vec::new();
    let mut chunk = [0u8; 4096];
    while let Ok(n) = source.read(&mut chunk) {
        if n == 0 {
            break;
        }
        kept.extend_from_slice(&chunk[..n]);
        if kept.len() > 16_384 {
            kept.drain(..kept.len() - 4_096);
        }
    }
    String::from_utf8_lossy(&kept).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_only_on_lf_and_skips_garbage() {
        let input = "{\"a\":\"x\u{2028}y\"}\r\nbukan json\n{\"a\":2}\n";
        let mut seen = vec![];
        read_records(input.as_bytes(), |r| seen.push(r["a"].clone()));
        assert_eq!(seen, vec![json!("x\u{2028}y"), json!(2)]);
    }
}
