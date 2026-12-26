//! Pratinjau file: mengenali jenisnya dan menyiapkan isinya untuk tampilan.
use calamine::{open_workbook_auto, Data, Reader};
use serde::Serialize;
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, Instant, UNIX_EPOCH};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

use crate::env::{command, shown};
use crate::{blocking, env, App, Result};

const MAX_BYTES: u64 = 100 << 20;
const MAX_TEXT: u64 = 1 << 20;
const MAX_ROWS: usize = 5000;
const MAX_COLUMNS: usize = 200;
const MAX_FILES: usize = 30_000;

#[derive(Serialize, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    /// Ditampilkan oleh browser: PDF, HTML, video, dan audio.
    Web,
    Image,
    Docx,
    Sheet,
    /// Diubah ke PDF oleh LibreOffice.
    Office,
    Markdown,
    Text,
    Unknown,
}

fn kind_of(path: &Path) -> Kind {
    let end = path.extension().unwrap_or_default().to_string_lossy().to_lowercase();
    match end.as_str() {
        "pdf" | "html" | "htm" | "xhtml" | "mp4" | "m4v" | "webm" | "mov" | "mkv" | "ogv" | "mp3" | "ogg" | "oga" | "opus" | "wav" | "flac" | "m4a" | "aac" => Kind::Web,
        "png" | "jpg" | "jpeg" | "jfif" | "gif" | "webp" | "svg" | "bmp" | "ico" | "avif" => Kind::Image,
        "docx" | "docm" | "dotx" => Kind::Docx,
        "xlsx" | "xlsm" | "xlsb" | "xls" | "ods" | "csv" | "tsv" => Kind::Sheet,
        "doc" | "odt" | "rtf" | "ppt" | "pptx" | "pps" | "ppsx" | "potx" | "odp" | "odg" => Kind::Office,
        "md" | "markdown" | "mdx" => Kind::Markdown,
        _ if is_text(path) => Kind::Text,
        _ => Kind::Unknown,
    }
}

/// Potongan awalnya UTF-8 tanpa byte nol.
fn is_text(path: &Path) -> bool {
    let mut start = Vec::new();
    if File::open(path).and_then(|file| file.take(8192).read_to_end(&mut start)).is_err() || start.contains(&0) {
        return false;
    }
    // Huruf terakhir boleh terpotong oleh batas baca.
    std::str::from_utf8(&start).map_or_else(|e| e.error_len().is_none(), |_| true)
}

/// Jalur bila alamat `file://` ini lebih baik dibuka di pratinjau daripada di browser.
pub fn previewed(url: &str) -> Option<PathBuf> {
    let path = from_url(url)?;
    (path.is_file() && kind_of(&path) != Kind::Web).then_some(path)
}

fn from_url(url: &str) -> Option<PathBuf> {
    let url = url.split(['?', '#']).next()?;
    url::Url::parse(url).ok().filter(|url| url.scheme() == "file")?.to_file_path().ok()
}

/// Jalur seperti yang ditulis orang atau model: relatif, `~/`, `file://`, atau berakhiran `:baris`, beserta barisnya.
fn resolve(text: &str, cwd: &str, home: &str) -> Option<(PathBuf, Option<u32>)> {
    let text = text.trim();
    let at = |text: &str| -> Option<PathBuf> {
        let path = match text.strip_prefix("~/") {
            Some(rest) => Path::new(home).join(rest),
            None if cwd.is_empty() && !Path::new(text).is_absolute() => return None,
            None => Path::new(cwd).join(text),
        };
        path.exists().then_some(path)
    };
    if text.starts_with("file://") {
        return from_url(text).filter(|path| path.exists()).map(|path| (path, None));
    }
    let (mut short, mut number) = (text, None);
    loop {
        if let Some(path) = at(short) {
            return Some((path, number));
        }
        let (rest, line) = short.rsplit_once(':')?;
        if line.is_empty() || !line.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        // Pada `file:12:3` yang tersisa terakhir adalah barisnya.
        number = line.parse().ok();
        short = rest;
    }
}

#[derive(Serialize)]
pub struct FileInfo {
    path: String,
    name: String,
    /// Alamat `file://` untuk jenis `web`.
    url: String,
    kind: Kind,
    size: u64,
    modified: u64,
    line: Option<u32>,
}

#[tauri::command]
pub async fn file_info(handle: AppHandle, path: String, cwd: String) -> Result<FileInfo> {
    blocking(move || {
        let home = handle.state::<App>().env.get("HOME").cloned().unwrap_or_default();
        let (path, line) = resolve(&path, &cwd, &home).ok_or(format!("File tidak ditemukan: {path}"))?;
        Ok(FileInfo { line, ..about(&path)? })
    })
    .await?
}

fn about(path: &Path) -> Result<FileInfo> {
    let path = dunce::canonicalize(path).map_err(|e| e.to_string())?;
    let about = path.metadata().map_err(|e| e.to_string())?;
    if !about.is_file() {
        return Err("Yang ini bukan file.".into());
    }
    Ok(FileInfo {
        name: path.file_name().unwrap_or_default().to_string_lossy().into(),
        url: url_of(&path),
        kind: kind_of(&path),
        size: about.len(),
        modified: about.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64),
        path: shown(&path),
        line: None,
    })
}

fn url_of(path: &Path) -> String {
    url::Url::from_file_path(path).map(String::from).unwrap_or_default()
}

#[tauri::command]
pub async fn choose_file(handle: AppHandle, cwd: String) -> Result<Option<String>> {
    blocking(move || {
        let mut dialog = handle.dialog().file();
        if !cwd.is_empty() {
            dialog = dialog.set_directory(cwd);
        }
        Some(shown(&dialog.blocking_pick_file()?.into_path().ok()?))
    })
    .await
}

fn small_enough(path: &str, limit: u64) -> Result<()> {
    let size = std::fs::metadata(path).map_err(|e| e.to_string())?.len();
    if size > limit { Err("File ini terlalu besar untuk pratinjau.".into()) } else { Ok(()) }
}

#[tauri::command]
pub async fn file_bytes(path: String) -> Result<tauri::ipc::Response> {
    blocking(move || {
        small_enough(&path, MAX_BYTES)?;
        std::fs::read(&path).map(tauri::ipc::Response::new).map_err(|e| e.to_string())
    })
    .await?
}

#[derive(Serialize)]
pub struct Text {
    text: String,
    cut: bool,
    /// Bukan UTF-8 utuh; menyimpannya kembali akan merusak isinya.
    broken: bool,
}
#[tauri::command]
pub async fn file_text(path: String) -> Result<Text> {
    blocking(move || {
        let mut bytes = Vec::new();
        File::open(&path).and_then(|file| file.take(MAX_TEXT + 1).read_to_end(&mut bytes)).map_err(|e| e.to_string())?;
        let cut = bytes.len() as u64 > MAX_TEXT;
        bytes.truncate(MAX_TEXT as usize);
        let text = String::from_utf8_lossy(&bytes);
        let broken = matches!(text, std::borrow::Cow::Owned(_)) && !cut;
        Ok(Text { text: text.into_owned(), cut, broken })
    })
    .await?
}

/// Simpan dari editor. `None` bila isi di komputer bukan lagi `before`, jadi perubahan Pi tidak tertimpa.
#[tauri::command]
pub async fn file_save(path: PathBuf, before: String, text: String) -> Result<Option<FileInfo>> {
    blocking(move || save(&path, &before, &text)).await?
}
fn save(path: &Path, before: &str, text: &str) -> Result<Option<FileInfo>> {
    match std::fs::read(path) {
        Ok(now) if now != before.as_bytes() => return Ok(None),
        // Yang sudah dihapus dibuat lagi.
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(format!("Gagal menyimpan: {e}")),
        _ => {}
    }
    // Ditulis di tempat supaya izin, pemilik, dan tautannya tetap. Bila gagal, cadangannya masih ada di tampilan.
    std::fs::write(path, text).map_err(|e| format!("Gagal menyimpan: {e}"))?;
    about(path).map(Some)
}

/// Isi file di commit terakhir. `None` bila belum ada di Git.
#[tauri::command]
pub async fn file_committed(app: tauri::State<'_, App>, path: PathBuf) -> Result<Option<String>> {
    let env = app.env.clone();
    blocking(move || {
        let (folder, name) = (path.parent()?, path.file_name()?.to_str()?);
        let output = command("git", &env).arg("-C").arg(folder).args(["show", &format!("HEAD:./{name}")]).output().ok()?;
        output.status.success().then(|| String::from_utf8(output.stdout).ok()).flatten()
    })
    .await
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Entry {
    name: String,
    path: String,
    folder: bool,
}
#[tauri::command]
pub async fn folder_list(path: PathBuf) -> Result<Vec<Entry>> {
    blocking(move || {
        let mut entries: Vec<Entry> = std::fs::read_dir(&path)
            .map_err(|e| e.to_string())?
            .flatten()
            .filter(|entry| entry.file_name() != ".git")
            .map(|entry| Entry {
                name: entry.file_name().to_string_lossy().into(),
                path: shown(&entry.path()),
                folder: entry.path().is_dir(),
            })
            .collect();
        entries.sort_by_key(|entry| (!entry.folder, entry.name.to_lowercase()));
        entries.truncate(3000);
        Ok(entries)
    })
    .await?
}

/// Semua file proyek, relatif. Di dalam Git, yang diabaikan `.gitignore` tidak ikut.
#[tauri::command]
pub async fn project_files(app: tauri::State<'_, App>, cwd: PathBuf) -> Result<Vec<String>> {
    let env = app.env.clone();
    blocking(move || {
        let git = command("git", &env).arg("-C").arg(&cwd).args(["ls-files", "-z", "-co", "--exclude-standard", "--deduplicate"]).output();
        let mut files: Vec<String> = match git {
            Ok(output) if output.status.success() => output.stdout.split(|b| *b == 0).filter(|name| !name.is_empty()).map(|name| String::from_utf8_lossy(name).into_owned()).collect(),
            _ => walk(&cwd),
        };
        files.truncate(MAX_FILES);
        files.sort_by_key(|name| name.to_lowercase());
        files
    })
    .await
}
fn walk(root: &Path) -> Vec<String> {
    const SKIPPED: [&str; 8] = ["node_modules", "target", "dist", "build", "venv", "__pycache__", "vendor", "snap"];
    let (mut files, mut folders) = (Vec::new(), std::collections::VecDeque::from([root.to_path_buf()]));
    let start = Instant::now();
    while let Some(folder) = folders.pop_front() {
        // Folder rumah bisa besar sekali; yang terdekat sudah didahulukan.
        if files.len() >= MAX_FILES || start.elapsed() > Duration::from_secs(3) {
            break;
        }
        for entry in std::fs::read_dir(folder).into_iter().flatten().flatten() {
            let (name, kind) = (entry.file_name(), entry.file_type());
            let name = name.to_string_lossy();
            if kind.as_ref().is_ok_and(|kind| kind.is_dir()) {
                if !name.starts_with('.') && !SKIPPED.contains(&&*name) {
                    folders.push_back(entry.path());
                }
            } else if let Ok(path) = entry.path().strip_prefix(root) {
                files.push(shown(path));
            }
        }
    }
    files
}

#[tauri::command]
pub fn open_code(app: tauri::State<App>, path: String, line: u32) -> Result<()> {
    let program = ["code", "codium", "vscodium", "code-oss", "cursor"].iter().find_map(|name| env::find_program(&app.env, name)).ok_or("VS Code tidak ditemukan di komputer ini.")?;
    let mut child = command(program, &app.env)
        .arg("--goto")
        .arg(format!("{path}:{line}"))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Gagal membuka file: {e}"))?;
    std::thread::spawn(move || child.wait());
    Ok(())
}

#[derive(Serialize, Default, Debug)]
pub struct Sheet {
    names: Vec<String>,
    rows: Vec<Vec<String>>,
    /// Ukuran asli, sebelum dipotong.
    total: usize,
    columns: usize,
}
#[tauri::command]
pub async fn file_sheet(path: String, sheet: usize) -> Result<Sheet> {
    blocking(move || {
        small_enough(&path, MAX_BYTES)?;
        let end = Path::new(&path).extension().unwrap_or_default().to_string_lossy().to_lowercase();
        if end == "csv" || end == "tsv" { read_csv(&path, end == "tsv") } else { read_book(&path, sheet) }
    })
    .await?
}

fn read_book(path: &str, sheet: usize) -> Result<Sheet> {
    let mut book = open_workbook_auto(path).map_err(|e| format!("Spreadsheet tidak bisa dibaca: {e}"))?;
    let names = book.sheet_names();
    let Some(range) = book.worksheet_range_at(sheet) else { return Ok(Sheet { names, ..Default::default() }) };
    let range = range.map_err(|e| format!("Spreadsheet tidak bisa dibaca: {e}"))?;
    let Some((height, width)) = range.end() else { return Ok(Sheet { names, ..Default::default() }) };
    let (total, columns) = (height as usize + 1, width as usize + 1);
    // Mulai dari A1 supaya nomor baris dan huruf kolom sama dengan aslinya.
    let rows = (0..total.min(MAX_ROWS) as u32)
        .map(|y| (0..columns.min(MAX_COLUMNS) as u32).map(|x| range.get_value((y, x)).map(cell).unwrap_or_default()).collect())
        .collect();
    Ok(Sheet { names, rows, total, columns })
}

fn cell(value: &Data) -> String {
    match value {
        Data::Float(n) => number(*n),
        Data::Bool(yes) => if *yes { "TRUE" } else { "FALSE" }.into(),
        Data::DateTime(at) if at.is_duration() => {
            let minutes = (at.as_f64() * 1440.0).round() as i64;
            format!("{}:{:02}", minutes / 60, minutes % 60)
        }
        Data::DateTime(at) => at.as_datetime().map_or_else(|| number(at.as_f64()), |at| {
            let text = at.to_string();
            text.strip_suffix(":00").map(|text| text.strip_suffix(" 00:00").unwrap_or(text).to_string()).unwrap_or(text)
        }),
        other => other.to_string(),
    }
}
/// Tanpa sisa pembulatan biner: 0.1 + 0.2 tampil sebagai 0.3.
fn number(n: f64) -> String {
    if n != 0.0 && (n.abs() < 1e-6 || n.abs() >= 1e15) {
        return format!("{n:e}");
    }
    let text = format!("{n:.10}");
    text.trim_end_matches('0').trim_end_matches('.').to_string()
}

fn read_csv(path: &str, tabs: bool) -> Result<Sheet> {
    let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
    let bytes = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(&bytes);
    let first = bytes.split(|b| *b == b'\n').next().unwrap_or_default();
    let count = |sign: u8| first.iter().filter(|b| **b == sign).count();
    let sign = if tabs { b'\t' } else { *[b',', b';', b'\t', b'|'].iter().rev().max_by_key(|sign| count(**sign)).unwrap() };
    let mut sheet = Sheet { names: vec![String::new()], ..Default::default() };
    let mut reader = csv::ReaderBuilder::new().delimiter(sign).has_headers(false).flexible(true).from_reader(bytes);
    for row in reader.byte_records() {
        let row = row.map_err(|e| e.to_string())?;
        sheet.total += 1;
        sheet.columns = sheet.columns.max(row.len());
        if sheet.rows.len() < MAX_ROWS {
            sheet.rows.push(row.iter().take(MAX_COLUMNS).map(|cell| String::from_utf8_lossy(cell).into_owned()).collect());
        }
    }
    Ok(sheet)
}

/// Ubah dokumen kantor menjadi PDF. `None` bila LibreOffice tidak terpasang.
#[tauri::command]
pub async fn file_office(handle: AppHandle, path: String) -> Result<Option<String>> {
    blocking(move || {
        let app = handle.state::<App>();
        let Some(program) = ["soffice", "libreoffice"].iter().find_map(|name| env::find_program(&app.env, name)).or_else(crate::os::office) else { return Ok(None) };
        let source = Path::new(&path);
        let about = source.metadata().map_err(|e| e.to_string())?;
        let folder = app.data.join("previews");
        // Folder sendiri per isi file, supaya yang sudah diubah tidak dikerjakan ulang.
        let key = {
            use std::hash::{DefaultHasher, Hash, Hasher};
            let mut hash = DefaultHasher::new();
            (&path, about.len(), about.modified().ok()).hash(&mut hash);
            format!("{:x}", hash.finish())
        };
        let out = folder.join(key);
        let done = out.join(source.file_stem().unwrap_or_default()).with_added_extension("pdf");
        if !done.is_file() {
            // Profil sendiri, supaya tetap jalan saat LibreOffice sedang dibuka pengguna.
            convert(&program, &app.env, &folder.join("profile"), source, &out)?;
        }
        if done.is_file() { Ok(Some(url_of(&done))) } else { Err("LibreOffice tidak bisa membuka file ini.".into()) }
    })
    .await?
}

fn convert(program: &Path, vars: &env::Env, profile: &Path, source: &Path, out: &Path) -> Result<()> {
    // LibreOffice hanya mau satu proses per profil.
    static TURN: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _turn = TURN.lock().unwrap_or_else(|e| e.into_inner());
    std::fs::create_dir_all(out).map_err(|e| e.to_string())?;
    let mut child = command(program, vars)
        .arg(format!("-env:UserInstallation={}", url_of(profile)))
        .args(["--headless", "--norestore", "--convert-to", "pdf", "--outdir"])
        .arg(out)
        .arg(source)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("LibreOffice gagal dijalankan: {e}"))?;
    let start = Instant::now();
    while child.try_wait().map_err(|e| e.to_string())?.is_none() {
        if start.elapsed() > Duration::from_secs(90) {
            let _ = child.kill();
            let _ = child.wait();
            return Err("LibreOffice terlalu lama membuka file ini.".into());
        }
        std::thread::sleep(Duration::from_millis(80));
    }
    Ok(())
}

/// Buka dengan aplikasi bawaan komputer.
#[tauri::command]
pub fn open_file(app: tauri::State<App>, path: String) -> Result<()> {
    if !Path::new(&path).is_absolute() {
        return Err("File tidak ditemukan.".into());
    }
    crate::os::open(&path, &app.env).map_err(|e| format!("Gagal membuka file: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn finds_files_the_way_people_write_them() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_str().unwrap();
        for name in ["a b.txt", "c:9"] {
            std::fs::write(dir.path().join(name), "x").unwrap();
        }
        let file = Some((dir.path().join("a b.txt"), None));
        assert_eq!(resolve("a b.txt", root, "/"), file);
        assert_eq!(resolve("a b.txt:12:3", root, "/"), Some((dir.path().join("a b.txt"), Some(12))));
        assert_eq!(resolve("~/a b.txt", "/", root), file);
        assert_eq!(resolve(&format!("file://{root}/a%20b.txt#x"), "/", "/"), file);
        assert_eq!(resolve("c:9", root, "/"), Some((dir.path().join("c:9"), None)));
        assert_eq!(resolve("tidak ada:x", root, "/"), None);
        assert_eq!(resolve("a b.txt", "", "/"), None);
    }

    #[cfg(unix)]
    #[test]
    fn never_saves_over_a_change_it_has_not_seen() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.sh");
        let read = || std::fs::read_to_string(&path).unwrap();
        std::fs::write(&path, "satu\r\n").unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        assert!(save(&path, "satu\r\n", "dua\r\n").unwrap().is_some());
        assert_eq!((read().as_str(), path.metadata().unwrap().permissions().mode() & 0o777), ("dua\r\n", 0o755));
        assert!(save(&path, "satu\r\n", "tiga").unwrap().is_none());
        assert_eq!(read(), "dua\r\n");
        std::fs::remove_file(&path).unwrap();
        assert!(save(&path, "dua\r\n", "empat").unwrap().is_some());
        assert_eq!(read(), "empat");
    }

    #[test]
    fn walks_without_heavy_folders() {
        let dir = tempfile::tempdir().unwrap();
        for name in ["a.txt", "src/b.rs", "node_modules/x/c.js", ".cache/d"] {
            let path = dir.path().join(name);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, "").unwrap();
        }
        assert_eq!(walk(dir.path()), ["a.txt", "src/b.rs"]);
    }

    #[test]
    fn recognizes_kinds() {
        let dir = tempfile::tempdir().unwrap();
        let put = |name: &str, body: &[u8]| {
            let path = dir.path().join(name);
            std::fs::write(&path, body).unwrap();
            path
        };
        assert_eq!(kind_of(Path::new("A.PDF")), Kind::Web);
        assert_eq!(kind_of(&put("Makefile", b"all:\n")), Kind::Text);
        assert_eq!(kind_of(&put("x.dat", b"\0\x01")), Kind::Unknown);
        let mut long = vec![b'a'; 8191];
        long.extend("é".bytes());
        assert_eq!(kind_of(&put("panjang", &long)), Kind::Text);
        assert_eq!(kind_of(&put("latin", b"caf\xe9 x")), Kind::Unknown);
    }

    #[test]
    fn reads_csv_with_any_separator() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.csv");
        std::fs::write(&path, "\u{feff}nama;kota\n\"Ani; B\";\"baris\ndua\"\nCici\n").unwrap();
        let sheet = read_csv(path.to_str().unwrap(), false).unwrap();
        assert_eq!(sheet.rows, [vec!["nama", "kota"], vec!["Ani; B", "baris\ndua"], vec!["Cici"]]);
        assert_eq!((sheet.total, sheet.columns), (3, 2));
    }

    #[test]
    fn writes_numbers_like_a_spreadsheet() {
        assert_eq!(number(0.1 + 0.2), "0.3");
        assert_eq!(number(1500.0), "1500");
        assert_eq!(number(-2.5), "-2.5");
        assert_eq!(number(0.0), "0");
        assert_eq!(number(1e20), "1e20");
    }
}
