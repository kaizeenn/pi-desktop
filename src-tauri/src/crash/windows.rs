//! Di Windows, catatan crash sudah dibuat sistemnya sendiri (Event Viewer), jadi di sini tidak ada.
use std::path::{Path, PathBuf};

pub fn watch(_: &Path) -> Option<PathBuf> {
    None
}
