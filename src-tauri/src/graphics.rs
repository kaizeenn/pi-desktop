//! Memilih cara menggambar jendela. Crash di dalam driver GPU mematikan aplikasinya, bukan hanya halamannya.
//!
//! - NVIDIA: digambar Mesa di CPU, dan driver NVIDIA tidak dimuat. WebKitGTK bisa crash di dalam EGL-nya.
//! - Lainnya (AMD, Intel, ...): GPU dipakai seperti biasa. Bila pernah crash di bagian grafis, versi ini
//!   seterusnya digambar di CPU; versi berikutnya mencoba GPU lagi.
//! - Tanpa GPU: tampilan melepas efek yang berat, lihat `software`.
//! - Semuanya: penampung gambar WebKit harus ada, lihat `choose` dan `guard`.
//!
//! `PI_DESKTOP_GPU=1` selalu memakai GPU, `PI_DESKTOP_GPU=0` tidak pernah.
use crate::env::Env;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

const IDENTIFIER: &str = "dev.pigui.desktop";
static SOFTWARE: OnceLock<bool> = OnceLock::new();
static REPLACED: OnceLock<Vec<(&str, Option<String>)>> = OnceLock::new();

/// Panggil paling awal, sebelum ada thread atau jendela.
pub fn choose() {
    let nvidia = Path::new("/proc/driver/nvidia").exists() || vendor("nvidia").is_some();
    if crate::crash::last_log(&data()).is_some_and(|log| is_graphics(&log)) {
        distrust();
    }
    // Tanpa penampung gambar milik WebKit, halaman yang memakai View Transitions (YouTube) menjatuhkan
    // aplikasinya. Dua pengaturan ini membuat penampung itu tidak ada, jadi tidak pernah dipakai di sini.
    let unwanted = ["WEBKIT_DISABLE_DMABUF_RENDERER", "WEBKIT_DISABLE_COMPOSITING_MODE"];
    let asked = unwanted.iter().any(|name| std::env::var(name).is_ok_and(|value| !value.is_empty() && value != "0"));
    let avoid = match std::env::var("PI_DESKTOP_GPU").as_deref() {
        Ok("1") => false,
        Ok("0") => true,
        _ => nvidia || asked || std::fs::read_to_string(mark()).is_ok_and(|version| version == env!("CARGO_PKG_VERSION")),
    };
    let _ = SOFTWARE.set(avoid || !has_gpu());
    // Nilai `None` berarti dihapus.
    let mut vars: Vec<(&str, Option<String>)> = unwanted.map(|name| (name, None)).into();
    if avoid {
        // Gambar dikirim lewat memori biasa, bukan memori GPU.
        vars.push(("WEBKIT_DMABUF_RENDERER_FORCE_SHM", Some("1".into())));
        if let Some(mesa) = vendor("mesa") {
            vars.extend([
                ("__EGL_VENDOR_LIBRARY_FILENAMES", Some(mesa.to_string_lossy().into_owned())),
                ("__GLX_VENDOR_LIBRARY_NAME", Some("mesa".into())),
                ("LIBGL_ALWAYS_SOFTWARE", Some("1".into())),
                ("GBM_BACKEND", None),
                ("GALLIUM_DRIVER", None),
                ("MESA_LOADER_DRIVER_OVERRIDE", None),
            ]);
        }
    }
    let _ = REPLACED.set(vars.iter().map(|(name, _)| (*name, std::env::var(name).ok())).collect());
    for (name, value) in vars {
        match value {
            Some(value) => std::env::set_var(name, value),
            None => std::env::remove_var(name),
        }
    }
}

fn has_gpu() -> bool {
    std::fs::read_dir("/dev/dri").is_ok_and(|mut files| files.any(|file| file.is_ok_and(|file| file.file_name().to_string_lossy().starts_with("renderD"))))
}

/// Gambar dihitung CPU. Jangan pakai `HardwareAccelerationPolicy::Never` untuk meringankannya: di WebKitGTK 2.52
/// roda mouse lalu tidak pernah sampai ke halaman. Tampilan cukup melepas efek yang berat, lihat `.cpu` di extra.css.
pub fn software() -> bool {
    SOFTWARE.get() == Some(&true)
}

/// Untuk halaman situs. Bila WebKit tidak bisa menyiapkan penampung gambarnya (OpenGL tidak jalan), matikan
/// fitur yang tetap mencoba memakainya; WebKitGTK 2.52 crash di `AcceleratedBackingStore::update`.
pub fn guard(settings: &webkit2gtk::Settings) {
    use webkit2gtk::SettingsExt;
    if settings.hardware_acceleration_policy() == webkit2gtk::HardwareAccelerationPolicy::Never {
        features(settings, |name| name.contains("ViewTransition").then_some(false));
    }
}
fn features(settings: &webkit2gtk::Settings, choose: impl Fn(&str) -> Option<bool>) {
    use webkit2gtk::glib::translate::ToGlibPtr;
    let settings: *mut webkit2gtk::ffi::WebKitSettings = settings.to_glib_none().0;
    type Ptr = *mut libc::c_void;
    // SAFETY: tanda tangan fungsi sesuai WebKitSettings.h dan WebKitFeature.h. Baru ada sejak 2.42, jadi dicari saat berjalan.
    unsafe {
        let find = |name: &std::ffi::CStr| Some(libc::dlsym(libc::RTLD_DEFAULT, name.as_ptr())).filter(|found| !found.is_null());
        let (Some(all), Some(length), Some(get), Some(identifier), Some(enable), Some(unref)) = (
            find(c"webkit_settings_get_all_features"),
            find(c"webkit_feature_list_get_length"),
            find(c"webkit_feature_list_get"),
            find(c"webkit_feature_get_identifier"),
            find(c"webkit_settings_set_feature_enabled"),
            find(c"webkit_feature_list_unref"),
        ) else {
            return;
        };
        let all: extern "C" fn() -> Ptr = std::mem::transmute(all);
        let length: extern "C" fn(Ptr) -> usize = std::mem::transmute(length);
        let get: extern "C" fn(Ptr, usize) -> Ptr = std::mem::transmute(get);
        let identifier: extern "C" fn(Ptr) -> *const libc::c_char = std::mem::transmute(identifier);
        let enable: extern "C" fn(*mut webkit2gtk::ffi::WebKitSettings, Ptr, libc::c_int) = std::mem::transmute(enable);
        let unref: extern "C" fn(Ptr) = std::mem::transmute(unref);
        let list = all();
        for at in 0..length(list) {
            let feature = get(list, at);
            if let Some(on) = choose(&std::ffi::CStr::from_ptr(identifier(feature)).to_string_lossy()) {
                enable(settings, feature, on.into());
            }
        }
        unref(list);
    }
}

/// Mulai pembukaan berikutnya, versi ini tidak memakai GPU.
pub fn distrust() {
    let _ = std::fs::create_dir_all(data());
    let _ = std::fs::write(mark(), env!("CARGO_PKG_VERSION"));
}

/// Program yang dijalankan Pi dan terminal tetap memakai GPU seperti biasa.
pub fn restore(mut env: Env) -> Env {
    for (name, old) in REPLACED.get().into_iter().flatten() {
        match old {
            Some(value) => env.insert(name.to_string(), value.clone()),
            None => env.remove(*name),
        };
    }
    env
}

/// Berkas pendaftaran driver EGL di komputer ini.
fn vendor(name: &str) -> Option<PathBuf> {
    ["/etc/glvnd/egl_vendor.d", "/usr/share/glvnd/egl_vendor.d"]
        .iter()
        .filter_map(|dir| std::fs::read_dir(dir).ok())
        .flatten()
        .flatten()
        .map(|file| file.path())
        .find(|path| path.file_name().is_some_and(|file| file.to_string_lossy().contains(name)))
}

fn data() -> PathBuf {
    let base = std::env::var_os("XDG_DATA_HOME").map(PathBuf::from).filter(|path| path.is_absolute());
    base.unwrap_or_else(|| PathBuf::from(std::env::var_os("HOME").unwrap_or_default()).join(".local/share")).join(IDENTIFIER)
}

fn mark() -> PathBuf {
    data().join("tanpa-gpu")
}

fn is_graphics(log: &str) -> bool {
    ["EGL", "libGL", "libgallium", "_dri.so", "libgbm", "libvulkan", "libdrm", "libva", "nvidia", "libwebkit2gtk", "Wayland"].iter().any(|part| log.contains(part))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_graphics_crashes_turn_the_gpu_off() {
        assert!(is_graphics("=== sinyal 11\n/usr/lib/libgallium-25.2.so(+0x1)"));
        assert!(is_graphics("Gdk-Message: Error 71 (Protocol error) dispatching to Wayland display."));
        assert!(!is_graphics("=== sinyal 06\n/usr/bin/pi-desktop(+0x1)\n/usr/lib/libc.so.6(+0x2)"));
    }

    #[test]
    fn identifier_matches_the_app() {
        let config: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(config["identifier"], IDENTIFIER);
    }
}
