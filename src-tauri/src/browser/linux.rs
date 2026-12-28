//! Browser bawaan di Linux: WebKitGTK di atas isi jendela.
use super::*;
use gtk::prelude::*;
use javascriptcore::ValueExt;
use tauri::WebviewWindow;
use webkit2gtk::{
    CookieManagerExt, CookiePersistentStorage, DownloadExt, LoadEvent, NavigationPolicyDecision, NavigationPolicyDecisionExt, NavigationType,
    PolicyDecisionExt, PolicyDecisionType, ResponsePolicyDecision, ResponsePolicyDecisionExt, SettingsExt, SnapshotOptions,
    SnapshotRegion, URIRequestExt, URIResponseExt, UserContentInjectedFrames, UserContentManagerExt, UserScript, UserScriptInjectionTime, WebContext, WebContextExt, WebInspectorExt, WebView, WebViewExt, WebsiteDataManager,
};

thread_local! {
    static OVERLAY: RefCell<Option<gtk::Overlay>> = const { RefCell::new(None) };
    static CONTEXT: RefCell<Option<WebContext>> = const { RefCell::new(None) };
}

#[derive(Clone)]
pub struct View(WebView);

impl View {
    pub fn url(&self) -> String {
        self.0.uri().unwrap_or_default().into()
    }
    pub fn title(&self) -> String {
        self.0.title().unwrap_or_default().into()
    }
    pub fn loading(&self) -> bool {
        self.0.is_loading()
    }
    pub fn can_go_back(&self) -> bool {
        self.0.can_go_back()
    }
    pub fn can_go_forward(&self) -> bool {
        self.0.can_go_forward()
    }
    pub fn load(&self, url: &str) {
        self.0.load_uri(url);
    }
    pub fn back(&self) {
        self.0.go_back();
    }
    /// Halaman yang gagal dimuat tidak menggantikan halaman sebelumnya.
    pub fn leave(&self) {}
    /// Izinnya dicabut; pemeriksaan saat halaman tiba yang akan menahannya.
    pub fn distrust(&self) {
        self.0.reload();
    }
    pub fn forward(&self) {
        self.0.go_forward();
    }
    pub fn reload(&self) {
        self.0.reload();
    }
    pub fn stop(&self) {
        self.0.stop_loading();
    }
    pub fn focus(&self) {
        self.0.grab_focus();
    }
    pub fn focused(&self) -> bool {
        self.0.has_focus()
    }
    pub fn inspect(&self) {
        if let Some(inspector) = self.0.inspector() {
            inspector.show();
        }
    }
    pub fn place(&self, area: [i32; 4]) {
        settle_in(&self.0, area);
    }
    pub fn show(&self) {
        self.0.show();
    }
    pub fn hide(&self) {
        self.0.hide();
    }
    pub fn destroy(self) {
        // SAFETY: tidak ada yang menyimpan widget ini selain VIEWS dan salinan lokal di sini.
        unsafe { self.0.destroy() };
    }

    pub fn photo(&self, done: impl FnOnce(Result<Vec<u8>>) + 'static) {
        let scale = self.0.scale_factor();
        self.0.snapshot(SnapshotRegion::Visible, SnapshotOptions::NONE, gtk::gio::Cancellable::NONE, move |surface| {
            done(surface.map_err(|e| e.to_string()).and_then(|surface| {
                let image = gtk::cairo::ImageSurface::try_from(surface).map_err(|_| "Gagal memotret halaman.".to_string())?;
                let photo = gtk::gdk::pixbuf_get_from_surface(&image, 0, 0, image.width(), image.height()).ok_or("Gagal memotret halaman.".to_string())?;
                // Satu piksel gambar sama dengan satu piksel halaman, juga di layar HiDPI.
                let photo = if scale > 1 { photo.scale_simple(photo.width() / scale, photo.height() / scale, gtk::gdk_pixbuf::InterpType::Bilinear).unwrap_or(photo) } else { photo };
                photo.save_to_bufferv("png", &[]).map_err(|e| e.to_string())
            }));
        });
    }

    /// Jalankan di dunia skrip sendiri, yang tidak terlihat oleh halaman.
    pub fn eval(&self, script: &str, done: impl FnOnce(Result<String>) + 'static) {
        self.0.evaluate_javascript(script, Some(WORLD), None, gtk::gio::Cancellable::NONE, move |value| {
            done(value.map(|v| ValueExt::to_str(&v).to_string()).map_err(|e| e.to_string()));
        });
    }

    pub fn mouse(&self, handle: &AppHandle, what: Mouse, x: f64, y: f64, done: impl FnOnce(Result<()>) + 'static) {
        let view = &self.0;
        let Some(window) = view.window().filter(|_| view.is_mapped()) else { return done(Err(COVERED.into())) };
        let away = !view.has_focus();
        send(view, &window, what, x, y);
        // Klik memindahkan papan ketik ke halaman; kembalikan bila pengguna sedang mengetik di aplikasi.
        if away && matches!(what, Mouse::Up(_)) && view.has_focus() {
            to_app(handle);
        }
        done(Ok(()));
    }
}

/// Bungkus isi jendela supaya WebView lain bisa ditaruh di atasnya. Dipanggil sekali, sebelum jendela dipakai.
pub fn install(window: &WebviewWindow) -> tauri::Result<()> {
    let (outer, content) = (window.gtk_window()?, window.default_vbox()?);
    let overlay = gtk::Overlay::new();
    outer.remove(&content);
    overlay.add(&content);
    outer.add(&overlay);
    overlay.show();
    OVERLAY.set(Some(overlay));
    Ok(())
}

fn context(handle: &AppHandle) -> WebContext {
    if let Some(context) = CONTEXT.with_borrow(Clone::clone) {
        return context;
    }
    let base = handle.state::<App>().data.join("browser");
    let folder = |name: &str| base.join(name).to_string_lossy().into_owned();
    let manager = WebsiteDataManager::builder().base_data_directory(folder("data")).base_cache_directory(folder("cache")).build();
    let context = WebContext::builder().website_data_manager(&manager).build();
    let _ = std::fs::create_dir_all(&base);
    if let Some(cookies) = context.cookie_manager() {
        cookies.set_persistent_storage(&folder("cookies.sqlite"), CookiePersistentStorage::Sqlite);
    }
    let events = handle.clone();
    context.connect_download_started(move |_, download| {
        let (events, failed) = (events.clone(), events.clone());
        download.connect_decide_destination(move |download, name| {
            let folder = gtk::glib::user_special_dir(gtk::glib::UserDirectory::Downloads).unwrap_or_else(|| gtk::glib::home_dir().join("Downloads"));
            let _ = std::fs::create_dir_all(&folder);
            let path = free_path(&folder, name);
            if let Ok(uri) = gtk::glib::filename_to_uri(&path, None) {
                download.set_destination(&uri);
            }
            let events = events.clone();
            download.connect_finished(move |_| {
                downloaded(&events, &path);
            });
            true
        });
        download.connect_failed(move |_, error| drop(failed.emit("browser-download", json!({ "error": error.to_string() }))));
    });
    for (host, pem) in certificates::all(handle) {
        allow(&context, &host, &pem);
    }
    CONTEXT.set(Some(context.clone()));
    context
}

fn allow(context: &WebContext, host: &str, pem: &str) {
    if let Ok(certificate) = gtk::gio::TlsCertificate::from_pem(pem) {
        context.allow_tls_certificate_for_host(&certificate, host);
    }
}
/// Izinkan sertifikat yang baru disetujui pengguna.
pub fn trust(blocked: &certificates::Blocked) {
    let host = url::Url::parse(&blocked.url).ok().and_then(|url| url.host_str().map(String::from)).unwrap_or_default();
    if let Some(context) = CONTEXT.with_borrow(Clone::clone) {
        allow(&context, &host, blocked.pem());
    }
}

fn reasons(errors: gtk::gio::TlsCertificateFlags) -> Vec<&'static str> {
    use gtk::gio::TlsCertificateFlags as Flags;
    let known = [
        (Flags::REVOKED, "revoked"),
        (Flags::EXPIRED, "expired"),
        (Flags::NOT_ACTIVATED, "early"),
        (Flags::BAD_IDENTITY, "name"),
        (Flags::INSECURE, "weak"),
        (Flags::UNKNOWN_CA, "unknown"),
    ];
    let found: Vec<_> = known.into_iter().filter(|(flag, _)| errors.contains(*flag)).map(|(_, name)| name).collect();
    if found.is_empty() { vec!["invalid"] } else { found }
}

/// Tab baru.
pub fn create(handle: &AppHandle, tab: &str) -> Option<View> {
    let view = WebView::with_context(&context(handle));
    add(handle, tab, &view)?;
    Some(View(view))
}

/// Hapus cookie, login, dan cache semua situs.
pub fn forget(handle: &AppHandle, done: impl FnOnce(Result<()>) + Send + 'static) {
    use webkit2gtk::{WebsiteDataManagerExtManual, WebsiteDataTypes};
    let Some(manager) = context(handle).website_data_manager() else { return done(Ok(())) };
    manager.clear(WebsiteDataTypes::ALL, gtk::glib::TimeSpan::from_seconds(0), gtk::gio::Cancellable::NONE, move |cleared| done(cleared.map_err(|e| e.to_string())));
}

pub fn leave_full(handle: &AppHandle) {
    if let Some(window) = handle.get_webview_window("main").and_then(|main| main.gtk_window().ok()) {
        window.unfullscreen();
    }
}

/// Pasang WebView baru sebagai tab.
fn add(handle: &AppHandle, tab: &str, view: &WebView) -> Option<()> {
    let overlay = OVERLAY.with_borrow(Clone::clone)?;
    if let Some(settings) = WebViewExt::settings(view) {
        crate::graphics::guard(&settings);
        settings.set_enable_developer_extras(true);
        settings.set_enable_back_forward_navigation_gestures(true);
    }
    // Dunia skrip dibuang WebKit begitu tidak ada yang memakainya; skrip kosong ini menahannya, beserta nomor elemennya.
    if let Some(scripts) = view.user_content_manager() {
        scripts.add_script(&UserScript::for_world("0", UserContentInjectedFrames::TopFrame, UserScriptInjectionTime::Start, WORLD, &[], &[]));
    }
    let report = {
        let (handle, tab) = (handle.clone(), tab.to_string());
        move |view: &WebView| changed(&handle, &tab, &View(view.clone()))
    };
    let (a, b, c, d) = (report.clone(), report.clone(), report.clone(), report);
    view.connect_uri_notify(a);
    view.connect_title_notify(b);
    view.connect_is_loading_notify(c);
    let (guard, id) = (handle.clone(), tab.to_string());
    view.connect_load_changed(move |view, event| match event {
        LoadEvent::Started => {
            certificates::clear(&id);
        }
        LoadEvent::Committed => {
            // WebKit mengingat izin per host sampai aplikasi ditutup. Port lain, atau izin yang sudah dicabut, ditahan di sini.
            let url = view.uri().unwrap_or_default();
            if let Some((certificate, errors)) = view.tls_info().filter(|(_, errors)| url.starts_with("https://") && !errors.is_empty()) {
                let pem = certificate.certificate_pem().unwrap_or_default();
                if !certificates::trusted(&guard, &url, &pem) {
                    certificates::block(&id, &url, pem.into(), reasons(errors));
                    view.stop_loading();
                }
            }
            d(view);
        }
        _ => {}
    });
    // Sambungan yang ditolak karena sertifikatnya kadang dilaporkan WebKit sebagai pembatalan; muat lagi untuk alasan aslinya.
    // Berhenti atas permintaan pengguna punya jenis kesalahan sendiri, jadi tidak ikut terulang.
    let tries = Cell::new(0);
    view.connect_load_failed(move |view, _, url, error| {
        if !url.starts_with("https://") || !error.matches(gtk::gio::IOErrorEnum::Cancelled) || tries.get() >= 3 {
            tries.set(0);
            return false;
        }
        tries.set(tries.get() + 1);
        let (view, url) = (view.clone(), url.to_string());
        gtk::glib::timeout_add_local_once(Duration::from_millis(150), move || {
            // Pengguna bisa saja sudah menuju tempat lain, atau menutup tabnya.
            if !view.is_loading() {
                view.load_uri(&url);
            }
        });
        true
    });
    let (guard, id) = (handle.clone(), tab.to_string());
    view.connect_load_failed_with_tls_errors(move |view, url, certificate, errors| {
        certificates::block(&id, url, certificate.certificate_pem().unwrap_or_default().into(), reasons(errors));
        changed(&guard, &id, &View(view.clone()));
        true
    });
    let (opener, parent) = (handle.clone(), tab.to_string());
    view.connect_create(move |view, action| {
        let uri = action.request().and_then(|r| r.uri()).unwrap_or_default();
        if !uri.is_empty() && !allowed(&uri) {
            return None;
        }
        let (tab, new) = (fresh(), WebView::with_related_view(view));
        add(&opener, &tab, &new)?;
        popped(&opener, &tab, &parent);
        Some(new.upcast())
    });
    let (closer, id) = (handle.clone(), tab.to_string());
    view.connect_close(move |_| {
        let _ = closer.emit("browser-close", json!({ "tab": id }));
    });
    let beside = handle.clone();
    view.connect_decide_policy(move |view, decision, kind| {
        match kind {
            PolicyDecisionType::Response => {
                let response = decision.downcast_ref::<ResponsePolicyDecision>().unwrap();
                let main = response.response().and_then(|r| r.uri()) == view.uri();
                if main && !response.is_mime_type_supported() {
                    decision.download();
                    return true;
                }
            }
            PolicyDecisionType::NavigationAction | PolicyDecisionType::NewWindowAction => {
                let action = decision.downcast_ref::<NavigationPolicyDecision>().and_then(|d| d.navigation_action());
                let uri = action.as_ref().and_then(|a| a.request()).and_then(|r| r.uri()).unwrap_or_default();
                if !allowed(&uri) {
                    decision.ignore();
                    return true;
                }
                let behind = action.is_some_and(|a| {
                    a.navigation_type() == NavigationType::LinkClicked
                        && (a.mouse_button() == 2 || a.modifiers() & gtk::gdk::ModifierType::CONTROL_MASK.bits() != 0)
                });
                if behind {
                    decision.ignore();
                    aside(&beside, &uri);
                    return true;
                }
            }
            _ => {}
        }
        false
    });
    // Klik kanan dari Pi tidak memunculkan menu di layar pengguna; menu buatan halaman tetap jalan.
    view.connect_context_menu(|_, _, _, _| ACTING.get());
    view.connect_script_dialog(|_, dialog| {
        if !ACTING.get() {
            return false;
        }
        note(|| format!("The page showed a dialog, now dismissed: \"{}\"", dialog.message().unwrap_or_default()));
        true
    });
    // WebKit melebarkan jendelanya, tetapi letak halaman di dalamnya urusan kita.
    let (enter, leave) = (tab.to_string(), (handle.clone(), tab.to_string()));
    view.connect_enter_fullscreen(move |view| {
        FULL.set(Some(enter.clone()));
        view.set_halign(gtk::Align::Fill);
        view.set_valign(gtk::Align::Fill);
        view.set_margin_start(0);
        view.set_margin_top(0);
        view.set_size_request(-1, -1);
        false
    });
    view.connect_leave_fullscreen(move |_| {
        end_full(&leave.0, &leave.1);
        false
    });
    view.connect_web_process_terminated({
        let (handle, tab) = (handle.clone(), tab.to_string());
        move |_, _| stopped(&handle, &tab)
    });
    let keys = handle.clone();
    view.connect_key_press_event(move |view, event| {
        use gtk::gdk::{keys::constants as key, ModifierType};
        let state = event.state();
        let (ctrl, alt) = (state.contains(ModifierType::CONTROL_MASK), state.contains(ModifierType::MOD1_MASK));
        let code = event.keyval();
        if code == key::F5 || (ctrl && code == key::r) {
            view.reload();
        } else if alt && code == key::Left {
            view.go_back();
        } else if alt && code == key::Right {
            view.go_forward();
        } else if let Some(name) = match code {
            key::l if ctrl => Some("address"),
            key::t if ctrl => Some("new"),
            key::w if ctrl => Some("close"),
            key::Tab if ctrl => Some("next"),
            key::ISO_Left_Tab if ctrl => Some("previous"),
            _ => None,
        } {
            to_app(&keys);
            let _ = keys.emit("browser-key", name);
        } else {
            return gtk::glib::Propagation::Proceed;
        }
        gtk::glib::Propagation::Stop
    });
    overlay.add_overlay(view);
    settle_in(view, AREA.get());
    VIEWS.with_borrow_mut(|views| views.push((tab.into(), View(view.clone()))));
    Some(())
}

/// Kembalikan papan ketik ke aplikasi.
pub fn to_app(handle: &AppHandle) {
    if let Some(main) = handle.get_webview_window("main") {
        let _ = main.with_webview(|main| main.inner().grab_focus());
    }
}

fn settle_in(view: &WebView, [x, y, width, height]: [i32; 4]) {
    view.set_halign(gtk::Align::Start);
    view.set_valign(gtk::Align::Start);
    view.set_margin_start(x);
    view.set_margin_top(y);
    view.set_size_request(width, height);
}

fn send(view: &WebView, window: &gtk::gdk::Window, what: Mouse, x: f64, y: f64) {
    use gtk::gdk::ffi::*;
    use gtk::glib::translate::ToGlibPtr;
    let (_, left, top) = window.origin();
    let (root_x, root_y) = (left as f64 + x, top as f64 + y);
    let device = window.display().default_seat().and_then(|seat| seat.pointer());
    let time = (gtk::glib::monotonic_time() / 1000) as u32;
    let held = |button: u32| if button == 1 { GDK_BUTTON1_MASK } else { GDK_BUTTON3_MASK };
    // SAFETY: kejadian dibuat, diisi sesuai jenisnya, dan dibebaskan di sini; gdk_event_free melepas acuan jendelanya.
    unsafe {
        let kind = match what {
            Mouse::Move(_) => GDK_MOTION_NOTIFY,
            // GDK mengirim klik biasa lalu klik ganda, dan WebKit mengabaikan yang pertama; di sini cukup yang kedua.
            Mouse::Down(_, 2) => GDK_DOUBLE_BUTTON_PRESS,
            Mouse::Down(..) => GDK_BUTTON_PRESS,
            Mouse::Up(_) => GDK_BUTTON_RELEASE,
        };
        let event = gdk_event_new(kind);
        if let Mouse::Move(down) = what {
            let motion = &mut *(event as *mut GdkEventMotion);
            motion.window = window.to_glib_full();
            (motion.time, motion.x, motion.y, motion.x_root, motion.y_root) = (time, x, y, root_x, root_y);
            motion.state = if down { GDK_BUTTON1_MASK } else { 0 };
        } else {
            let button = &mut *(event as *mut GdkEventButton);
            button.window = window.to_glib_full();
            (button.time, button.x, button.y, button.x_root, button.y_root) = (time, x, y, root_x, root_y);
            (button.button, button.state) = match what {
                Mouse::Up(number) => (number, held(number)),
                Mouse::Down(number, _) => (number, 0),
                Mouse::Move(_) => unreachable!(),
            };
        }
        if let Some(device) = &device {
            gdk_event_set_device(event, device.to_glib_none().0);
        }
        gtk::ffi::gtk_widget_event(view.upcast_ref::<gtk::Widget>().to_glib_none().0, event);
        gdk_event_free(event);
    }
}

