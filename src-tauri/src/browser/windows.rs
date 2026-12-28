//! Browser bawaan di Windows: WebView2 (Edge) sebagai jendela anak di atas isi aplikasi.
use super::*;
use std::rc::{Rc, Weak};
use std::sync::atomic::Ordering::Relaxed;
use tauri::{WebviewWindow, WindowEvent};
use webview2_com::Microsoft::Web::WebView2::Win32::*;
use webview2_com::{
    take_pwstr, AcceleratorKeyPressedEventHandler, ClearServerCertificateErrorActionsCompletedHandler, ServerCertificateErrorDetectedEventHandler, CallDevToolsProtocolMethodCompletedHandler, ContainsFullScreenElementChangedEventHandler, ContextMenuRequestedEventHandler,
    DevToolsProtocolEventReceivedEventHandler, DocumentTitleChangedEventHandler, FocusChangedEventHandler, HistoryChangedEventHandler, NavigationCompletedEventHandler, NavigationStartingEventHandler, ProcessFailedEventHandler,
    SourceChangedEventHandler, WindowCloseRequestedEventHandler,
};
use windows::core::{Interface, BOOL, HSTRING, PWSTR};
use windows::Win32::UI::Input::KeyboardAndMouse::{GetKeyState, VIRTUAL_KEY, VK_CONTROL, VK_L, VK_MBUTTON, VK_SHIFT, VK_T, VK_TAB, VK_W};
use wry::dpi::{LogicalPosition, LogicalSize, PhysicalPosition};
use wry::{NewWindowResponse, Rect, WebContext, WebViewBuilder, WebViewBuilderExtWindows, WebViewExtWindows};

thread_local! {
    /// Semua tab memakai proses Edge dan data yang sama, terpisah dari tampilan aplikasi.
    static ENVIRONMENT: RefCell<Option<ICoreWebView2Environment>> = const { RefCell::new(None) };
}

struct Inner {
    web: wry::WebView,
    core: ICoreWebView2,
    loading: Cell<bool>,
    visible: Cell<bool>,
    focused: Cell<bool>,
    /// Alamat yang sedang dituju, untuk membedakan halaman dari isinya.
    going: RefCell<String>,
    /// Klik keberapa yang terakhir ditekan; pelepasannya harus menyebut angka yang sama.
    clicks: Cell<u32>,
}

#[derive(Clone)]
pub struct View(Rc<Inner>);

impl View {
    pub fn url(&self) -> String {
        self.0.web.url().unwrap_or_default()
    }
    pub fn title(&self) -> String {
        let mut title = PWSTR::null();
        // SAFETY: teksnya milik kita setelah dipanggil, dan dibebaskan take_pwstr.
        unsafe { self.0.core.DocumentTitle(&mut title) }.map(|_| take_pwstr(title)).unwrap_or_default()
    }
    pub fn loading(&self) -> bool {
        self.0.loading.get()
    }
    pub fn can_go_back(&self) -> bool {
        self.0.web.can_go_back().unwrap_or(false)
    }
    pub fn can_go_forward(&self) -> bool {
        self.0.web.can_go_forward().unwrap_or(false)
    }
    pub fn load(&self, url: &str) {
        let _ = self.0.web.load_url(url);
    }
    pub fn back(&self) {
        self.step(-1);
    }
    /// Tinggalkan halaman yang ditahan; Edge sudah mencatatnya sebagai halaman gagal.
    pub fn leave(&self) {
        if self.can_go_back() {
            self.step(-1);
        } else {
            self.load("about:blank");
        }
    }
    /// Izinnya dicabut: Edge harus bertanya lagi.
    pub fn distrust(&self) {
        let Ok(core) = self.0.core.cast::<ICoreWebView2_14>() else { return self.reload() };
        let weak = Rc::downgrade(&self.0);
        let done = ClearServerCertificateErrorActionsCompletedHandler::create(Box::new(move |_| {
            if let Some(view) = weak.upgrade().map(View) {
                view.reload();
            }
            Ok(())
        }));
        let _ = unsafe { core.ClearServerCertificateErrorActions(&done) };
    }
    pub fn forward(&self) {
        self.step(1);
    }
    /// Bukan GoBack milik WebView2: itu melompati halaman yang terbuka tanpa klik pengguna, misalnya yang dibuka Pi.
    fn step(&self, by: i64) {
        let core = self.0.core.clone();
        call(&self.0.core, "Page.getNavigationHistory", json!({}), move |history| {
            let Ok(history) = history else { return };
            let to = usize::try_from(history["currentIndex"].as_i64().unwrap_or(0) + by).ok().and_then(|at| history["entries"].get(at));
            if let Some(entry) = to {
                call(&core, "Page.navigateToHistoryEntry", json!({ "entryId": entry["id"] }), |_| {});
            }
        });
    }
    pub fn reload(&self) {
        let _ = self.0.web.reload();
    }
    pub fn stop(&self) {
        // SAFETY: di thread jendela, seperti semua yang di berkas ini.
        let _ = unsafe { self.0.core.Stop() };
    }
    pub fn focus(&self) {
        let _ = self.0.web.focus();
    }
    pub fn focused(&self) -> bool {
        self.0.focused.get()
    }
    pub fn inspect(&self) {
        let _ = unsafe { self.0.core.OpenDevToolsWindow() };
    }
    pub fn place(&self, [x, y, width, height]: [i32; 4]) {
        let _ = self.0.web.set_bounds(Rect { position: LogicalPosition::new(x, y).into(), size: LogicalSize::new(width, height).into() });
    }
    pub fn show(&self) {
        self.set_visible(true);
    }
    pub fn hide(&self) {
        self.set_visible(false);
    }
    fn set_visible(&self, on: bool) {
        if self.0.visible.replace(on) != on {
            let _ = self.0.web.set_visible(on);
        }
    }
    pub fn destroy(self) {
        self.hide();
    }

    pub fn photo(&self, done: impl FnOnce(Result<Vec<u8>>) + 'static) {
        use base64::Engine;
        let scale = self.scale();
        call(&self.0.core, "Page.captureScreenshot", json!({ "format": "png" }), move |reply| {
            done(reply.and_then(|reply| {
                let png = base64::engine::general_purpose::STANDARD.decode(reply["data"].as_str().unwrap_or("")).map_err(|e| e.to_string())?;
                if (scale - 1.0).abs() < 0.01 {
                    return Ok(png);
                }
                // Satu piksel gambar sama dengan satu piksel halaman, juga di layar HiDPI.
                let photo = image::load_from_memory(&png).map_err(|e| e.to_string())?;
                let (width, height) = ((photo.width() as f64 / scale).round() as u32, (photo.height() as f64 / scale).round() as u32);
                let mut out = std::io::Cursor::new(Vec::new());
                photo.resize_exact(width.max(1), height.max(1), image::imageops::FilterType::Triangle).write_to(&mut out, image::ImageFormat::Png).map_err(|e| e.to_string())?;
                Ok(out.into_inner())
            }));
        });
    }
    fn scale(&self) -> f64 {
        let mut scale = 1.0;
        if let Ok(controller) = self.0.web.controller().cast::<ICoreWebView2Controller3>() {
            let _ = unsafe { controller.RasterizationScale(&mut scale) };
        }
        scale
    }

    /// Jalankan di dunia skrip sendiri, yang tidak terlihat oleh halaman. Dunia dengan nama yang sama dipakai lagi
    /// selama halamannya belum berganti, beserta nomor elemennya.
    pub fn eval(&self, script: &str, done: impl FnOnce(Result<String>) + 'static) {
        let (core, script) = (self.0.core.clone(), script.to_string());
        call(&self.0.core, "Page.getFrameTree", json!({}), move |tree| {
            let frame = match tree {
                Ok(tree) => tree["frameTree"]["frame"]["id"].clone(),
                Err(error) => return done(Err(error)),
            };
            let next = core.clone();
            call(&core, "Page.createIsolatedWorld", json!({ "frameId": frame, "worldName": WORLD }), move |world| {
                let world = match world {
                    Ok(world) => world["executionContextId"].clone(),
                    Err(error) => return done(Err(error)),
                };
                call(&next, "Runtime.evaluate", json!({ "expression": script, "contextId": world, "returnByValue": true }), move |reply| {
                    done(reply.and_then(|reply| match reply["result"]["value"].as_str() {
                        Some(text) => Ok(text.to_string()),
                        None => Err(reply["exceptionDetails"]["exception"]["description"].as_str().unwrap_or("The page could not be read.").to_string()),
                    }));
                });
            });
        });
    }

    pub fn mouse(&self, _: &AppHandle, what: Mouse, x: f64, y: f64, done: impl FnOnce(Result<()>) + 'static) {
        if !self.0.visible.get() {
            return done(Err(COVERED.into()));
        }
        let name = |button: u32| if button == 3 { "right" } else { "left" };
        let mask = |button: u32| if button == 3 { 2 } else { 1 };
        let event = match what {
            Mouse::Move(held) => json!({ "type": "mouseMoved", "x": x, "y": y, "button": if held { "left" } else { "none" }, "buttons": u32::from(held) }),
            Mouse::Down(button, count) => {
                self.0.clicks.set(count);
                json!({ "type": "mousePressed", "x": x, "y": y, "button": name(button), "buttons": mask(button), "clickCount": count })
            }
            Mouse::Up(button) => json!({ "type": "mouseReleased", "x": x, "y": y, "button": name(button), "buttons": 0, "clickCount": self.0.clicks.get() }),
        };
        call(&self.0.core, "Input.dispatchMouseEvent", event, move |reply| done(reply.map(drop)));
    }
}

/// Panggil DevTools Protocol. Tidak dijawab bila halamannya keburu ditutup.
fn call(core: &ICoreWebView2, method: &str, input: Value, done: impl FnOnce(Result<Value>) + 'static) {
    let handler = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |status, text| {
        done(match status {
            Ok(()) => serde_json::from_str(&text).map_err(|e| e.to_string()),
            Err(error) => Err(serde_json::from_str::<Value>(&text).ok().and_then(|e| e["message"].as_str().map(String::from)).unwrap_or(error.message())),
        });
        Ok(())
    }));
    let _ = unsafe { core.CallDevToolsProtocolMethod(&HSTRING::from(method), &HSTRING::from(input.to_string()), &handler) };
}

/// Ikuti jendela utama: video layar penuh dan letak menu halaman bergantung padanya.
pub fn install(window: &WebviewWindow) -> tauri::Result<()> {
    let handle = window.app_handle().clone();
    window.on_window_event(move |event| match event {
        WindowEvent::Resized(_) => fill(&handle),
        WindowEvent::Moved(_) => {
            for (_, view) in VIEWS.with_borrow(Clone::clone) {
                let _ = unsafe { view.0.web.controller().NotifyParentWindowPositionChanged() };
            }
        }
        _ => {}
    });
    Ok(())
}

/// Tidak perlu apa-apa: Edge bertanya lagi saat halamannya dimuat ulang, dan jawabannya sudah tersimpan.
pub fn trust(_: &certificates::Blocked) {}

/// Penuhi jendela dengan tab yang videonya sedang layar penuh.
fn fill(handle: &AppHandle) {
    let Some(view) = FULL.with_borrow(Clone::clone).and_then(|tab| view(&tab)) else { return };
    if let Some(size) = handle.get_webview_window("main").and_then(|main| main.inner_size().ok()) {
        let _ = view.0.web.set_bounds(Rect { position: PhysicalPosition::new(0, 0).into(), size: size.into() });
    }
}

pub fn leave_full(handle: &AppHandle) {
    if let Some(main) = handle.get_webview_window("main") {
        let _ = main.set_fullscreen(false);
    }
}

/// Kembalikan papan ketik ke aplikasi.
pub fn to_app(handle: &AppHandle) {
    if let Some(main) = handle.get_webview_window("main") {
        let _ = main.with_webview(|main| drop(unsafe { main.controller().MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC) }));
    }
}

/// Hapus cookie, login, dan cache semua situs.
pub fn forget(handle: &AppHandle, done: impl FnOnce(Result<()>) + Send + 'static) {
    let open = VIEWS.with_borrow(|views| views.first().map(|(_, view)| view.clone()));
    // Tanpa tab, datanya hanya terjangkau lewat halaman sementara.
    let spare = open.is_none().then(fresh);
    let Some(view) = open.or_else(|| create(handle, spare.as_deref()?)) else { return done(Err("Browser ditutup.".into())) };
    let app = handle.clone();
    call(&view.0.core, "Network.clearBrowserCookies", json!({}), |_| {});
    let cleared = view.0.web.clear_all_browsing_data().map_err(|e| e.to_string());
    call(&view.0.core, "Network.clearBrowserCache", json!({}), move |_| {
        if let Some(tab) = spare {
            close(&app, &tab);
        }
        done(cleared);
    });
}

/// Tab baru.
pub fn create(handle: &AppHandle, tab: &str) -> Option<View> {
    let environment = ENVIRONMENT.with_borrow(Clone::clone);
    open(handle, tab, environment)
}

fn open(handle: &AppHandle, tab: &str, environment: Option<ICoreWebView2Environment>) -> Option<View> {
    let main = handle.get_webview_window("main")?;
    // WebContext dipakai sekali, untuk menyiapkan lingkungannya; harus tetap hidup selama halamannya ada.
    let context: &'static mut WebContext = Box::leak(Box::new(WebContext::new(Some(handle.state::<App>().data.join("browser")))));
    let mut builder = WebViewBuilder::new_with_web_context(context).with_visible(false).with_focused(false).with_devtools(true).with_navigation_handler(|url| allowed(&url));
    if let Some(environment) = environment {
        builder = builder.with_environment(environment);
    }
    let folder = handle.path().download_dir().ok();
    let (finished, opener, parent) = (handle.clone(), handle.clone(), tab.to_string());
    let builder = builder
        .with_download_started_handler(move |_, path| {
            let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
            if let Some(folder) = folder.as_deref().or(path.parent()).map(Path::to_path_buf) {
                let _ = std::fs::create_dir_all(&folder);
                *path = free_path(&folder, &name);
            }
            DOWNLOADS.fetch_add(1, Relaxed);
            true
        })
        .with_download_completed_handler(move |_, path, good| {
            let _ = DOWNLOADS.fetch_update(Relaxed, Relaxed, |count| count.checked_sub(1));
            match path.filter(|_| good) {
                Some(path) => downloaded(&finished, &path),
                None => drop(finished.emit("browser-download", json!({ "error": "Unduhan gagal." }))),
            }
        })
        .with_new_window_req_handler(move |url, features| {
            if !url.is_empty() && !allowed(&url) {
                return NewWindowResponse::Deny;
            }
            let down = |key: VIRTUAL_KEY| unsafe { GetKeyState(key.0.into()) } < 0;
            if !ACTING.get() && (down(VK_CONTROL) || down(VK_MBUTTON)) {
                aside(&opener, &url);
                return NewWindowResponse::Deny;
            }
            let tab = fresh();
            let Some(view) = open(&opener, &tab, Some(features.opener.environment)) else { return NewWindowResponse::Deny };
            popped(&opener, &tab, &parent);
            NewWindowResponse::Create { webview: view.0.core.clone() }
        });
    let web = builder.build_as_child(&main).ok()?;
    ENVIRONMENT.with_borrow_mut(|kept| {
        kept.get_or_insert_with(|| web.environment());
    });
    let core = web.webview();
    let view = View(Rc::new(Inner { web, core, loading: Cell::new(false), visible: Cell::new(false), focused: Cell::new(false), going: RefCell::default(), clicks: Cell::new(1) }));
    let _ = listen(handle, tab, &view);
    view.place(AREA.get());
    VIEWS.with_borrow_mut(|views| views.push((tab.into(), view.clone())));
    Some(view)
}

fn listen(handle: &AppHandle, tab: &str, view: &View) -> windows::core::Result<()> {
    let (core, weak) = (&view.0.core, Rc::downgrade(&view.0));
    let report = {
        let (handle, tab, weak) = (handle.clone(), tab.to_string(), weak.clone());
        move |loading: Option<bool>| {
            if let Some(view) = weak.upgrade().map(View) {
                if let Some(loading) = loading {
                    view.0.loading.set(loading);
                }
                changed(&handle, &tab, &view);
            }
        }
    };
    let (a, b, c, d, e) = (report.clone(), report.clone(), report.clone(), report.clone(), report);
    let token = &mut 0;
    // SAFETY: semua penangan ini dipanggil di thread jendela, dan argumennya hidup selama dipanggil.
    unsafe {
        let (going, id) = (weak.clone(), tab.to_string());
        core.add_NavigationStarting(
            &NavigationStartingEventHandler::create(Box::new(move |_, args| {
                let mut url = PWSTR::null();
                if let (Some(args), Some(view)) = (args, going.upgrade()) {
                    args.Uri(&mut url)?;
                    view.going.replace(take_pwstr(url));
                }
                certificates::clear(&id);
                a(Some(true));
                Ok(())
            })),
            token,
        )?;
        if let Ok(core) = core.cast::<ICoreWebView2_14>() {
            let (app, id, weak) = (handle.clone(), tab.to_string(), weak.clone());
            core.add_ServerCertificateErrorDetected(
                &ServerCertificateErrorDetectedEventHandler::create(Box::new(move |_, args| {
                    let Some(args) = args else { return Ok(()) };
                    let (mut url, mut pem, mut status) = (PWSTR::null(), PWSTR::null(), COREWEBVIEW2_WEB_ERROR_STATUS::default());
                    args.RequestUri(&mut url)?;
                    args.ServerCertificate()?.ToPemEncoding(&mut pem)?;
                    args.ErrorStatus(&mut status)?;
                    let (url, pem) = (take_pwstr(url), take_pwstr(pem));
                    if certificates::trusted(&app, &url, &pem) {
                        return args.SetAction(COREWEBVIEW2_SERVER_CERTIFICATE_ERROR_ACTION_ALWAYS_ALLOW);
                    }
                    args.SetAction(COREWEBVIEW2_SERVER_CERTIFICATE_ERROR_ACTION_CANCEL)?;
                    let Some(view) = weak.upgrade().map(View) else { return Ok(()) };
                    let going = view.0.going.borrow().clone();
                    if going.split('#').next() == url.split('#').next() {
                        let reason = match status {
                            COREWEBVIEW2_WEB_ERROR_STATUS_CERTIFICATE_COMMON_NAME_IS_INCORRECT => "name",
                            COREWEBVIEW2_WEB_ERROR_STATUS_CERTIFICATE_EXPIRED => "expired",
                            COREWEBVIEW2_WEB_ERROR_STATUS_CERTIFICATE_REVOKED => "revoked",
                            COREWEBVIEW2_WEB_ERROR_STATUS_CERTIFICATE_IS_INVALID => "unknown",
                            _ => "invalid",
                        };
                        certificates::block(&id, &going, pem, vec![reason]);
                        view.0.loading.set(false);
                        changed(&app, &id, &view);
                    }
                    Ok(())
                })),
                token,
            )?;
        }
        core.add_NavigationCompleted(&NavigationCompletedEventHandler::create(Box::new(move |_, _| Ok(b(Some(false))))), token)?;
        core.add_SourceChanged(&SourceChangedEventHandler::create(Box::new(move |_, _| Ok(c(None)))), token)?;
        core.add_DocumentTitleChanged(&DocumentTitleChangedEventHandler::create(Box::new(move |_, _| Ok(d(None)))), token)?;
        core.add_HistoryChanged(&HistoryChangedEventHandler::create(Box::new(move |_, _| Ok(e(None)))), token)?;

        let (closer, id) = (handle.clone(), tab.to_string());
        core.add_WindowCloseRequested(&WindowCloseRequestedEventHandler::create(Box::new(move |_, _| Ok(drop(closer.emit("browser-close", json!({ "tab": id })))))), token)?;

        let (app, id) = (handle.clone(), tab.to_string());
        core.add_ProcessFailed(
            &ProcessFailedEventHandler::create(Box::new(move |_, args| {
                let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
                if let Some(args) = args {
                    args.ProcessFailedKind(&mut kind)?;
                }
                if kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED {
                    stopped(&app, &id);
                }
                Ok(())
            })),
            token,
        )?;

        let (app, id) = (handle.clone(), tab.to_string());
        core.add_ContainsFullScreenElementChanged(
            &ContainsFullScreenElementChangedEventHandler::create(Box::new(move |core, _| {
                let mut full = BOOL::default();
                if let Some(core) = core {
                    core.ContainsFullScreenElement(&mut full)?;
                }
                if full.as_bool() {
                    FULL.set(Some(id.clone()));
                    if let Some(main) = app.get_webview_window("main") {
                        let _ = main.set_fullscreen(true);
                    }
                    fill(&app);
                } else {
                    end_full(&app, &id);
                }
                Ok(())
            })),
            token,
        )?;

        // Klik kanan dari Pi tidak memunculkan menu di layar pengguna; menu buatan halaman tetap jalan.
        if let Ok(core) = core.cast::<ICoreWebView2_11>() {
            core.add_ContextMenuRequested(
                &ContextMenuRequestedEventHandler::create(Box::new(|_, args| args.filter(|_| ACTING.get()).map_or(Ok(()), |args| args.SetHandled(true)))),
                token,
            )?;
        }

        // Dialog halaman (alert, confirm) ditutup sendiri selagi Pi bekerja.
        let dialogs = core.clone();
        core.GetDevToolsProtocolEventReceiver(&HSTRING::from("Page.javascriptDialogOpening"))?.add_DevToolsProtocolEventReceived(
            &DevToolsProtocolEventReceivedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args.filter(|_| ACTING.get()) else { return Ok(()) };
                let mut text = PWSTR::null();
                args.ParameterObjectAsJson(&mut text)?;
                let about: Value = serde_json::from_str(&take_pwstr(text)).unwrap_or_default();
                note(|| format!("The page showed a dialog, now dismissed: \"{}\"", about["message"].as_str().unwrap_or("")));
                call(&dialogs, "Page.handleJavaScriptDialog", json!({ "accept": false }), |_| {});
                Ok(())
            })),
            token,
        )?;
        call(core, "Page.enable", json!({}), |_| {});

        let controller = view.0.web.controller();
        let focus = |on: bool, weak: Weak<Inner>| {
            FocusChangedEventHandler::create(Box::new(move |_, _| {
                if let Some(view) = weak.upgrade() {
                    view.focused.set(on);
                }
                Ok(())
            }))
        };
        controller.add_GotFocus(&focus(true, weak.clone()), token)?;
        controller.add_LostFocus(&focus(false, weak), token)?;
        // Muat ulang, mundur, dan maju sudah ditangani Edge sendiri.
        let keys = handle.clone();
        controller.add_AcceleratorKeyPressed(
            &AcceleratorKeyPressedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let (mut kind, mut key) = (COREWEBVIEW2_KEY_EVENT_KIND::default(), 0);
                args.KeyEventKind(&mut kind)?;
                args.VirtualKey(&mut key)?;
                if kind != COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN || GetKeyState(VK_CONTROL.0.into()) >= 0 {
                    return Ok(());
                }
                let name = match VIRTUAL_KEY(key as u16) {
                    VK_L => "address",
                    VK_T => "new",
                    VK_W => "close",
                    VK_TAB if GetKeyState(VK_SHIFT.0.into()) < 0 => "previous",
                    VK_TAB => "next",
                    _ => return Ok(()),
                };
                args.SetHandled(true)?;
                to_app(&keys);
                let _ = keys.emit("browser-key", name);
                Ok(())
            })),
            token,
        )?;
    }
    Ok(())
}
