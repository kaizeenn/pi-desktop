//! Sertifikat yang tidak dikenal (Proxmox, router, NAS): halamannya ditahan sampai pengguna sendiri yang mengizinkan.
//! Izin hanya berlaku untuk satu sertifikat di satu alamat (port mana pun: sertifikatnya sama, jadi servernya sama), dan diingat sampai dicabut. Semuanya di thread utama.
use super::*;
use sha2::{Digest, Sha256};

/// Halaman yang ditahan di sebuah tab.
#[derive(Clone)]
pub struct Blocked {
    pub url: String,
    /// Sertifikatnya, dalam bentuk PEM.
    pem: String,
    reasons: Vec<&'static str>,
}

thread_local! {
    static BLOCKED: RefCell<HashMap<String, Blocked>> = RefCell::new(HashMap::new());
    /// Alamat beserta port, dan sertifikat yang diizinkan di situ. `None`: belum dibaca dari penyimpanan.
    static TRUSTED: RefCell<Option<HashMap<String, String>>> = const { RefCell::new(None) };
}

/// Host dan port, apa adanya.
fn place_of(url: &str) -> String {
    let Ok(url) = url::Url::parse(url) else { return String::new() };
    format!("{}:{}", url.host_str().unwrap_or(""), url.port_or_known_default().unwrap_or(0))
}

/// Host dari `place_of`. Alamat IPv6 memakai kurung, jadi titik dua terakhir selalu milik port.
fn host_of(place: &str) -> &str {
    place.rsplit_once(':').map_or(place, |(host, _)| host)
}

/// Isi sertifikat pertama, supaya beda baris baru atau rantai tidak dianggap sertifikat lain.
fn der(pem: &str) -> Vec<u8> {
    use base64::Engine;
    let body = pem.split("-----BEGIN CERTIFICATE-----").nth(1).and_then(|rest| rest.split("-----END").next()).unwrap_or("");
    let body: String = body.chars().filter(|c| !c.is_whitespace()).collect();
    base64::engine::general_purpose::STANDARD.decode(body).unwrap_or_default()
}

/// Sidik jari SHA-256, ditulis seperti di Proxmox dan browser lain.
fn fingerprint(pem: &str) -> String {
    Sha256::digest(der(pem)).iter().map(|byte| format!("{byte:02X}")).collect::<Vec<_>>().join(":")
}

/// Alamat di jaringan sendiri, tempat sertifikat buatan sendiri itu wajar.
fn is_local(url: &str) -> bool {
    match url::Url::parse(url).ok().and_then(|url| url.host().map(|host| host.to_owned())) {
        Some(url::Host::Ipv4(ip)) => ip.is_private() || ip.is_loopback() || ip.is_link_local() || (ip.octets()[0] == 100 && ip.octets()[1] & 0xc0 == 64),
        Some(url::Host::Ipv6(ip)) => ip.is_loopback() || ip.is_unique_local() || ip.is_unicast_link_local(),
        Some(url::Host::Domain(name)) => !name.contains('.') || [".localhost", ".local", ".lan", ".home", ".internal", ".home.arpa"].iter().any(|end| name.ends_with(end)),
        None => false,
    }
}

fn file(handle: &AppHandle) -> PathBuf {
    handle.state::<App>().data.join("browser").join("certificates.json")
}

fn with<T>(handle: &AppHandle, work: impl FnOnce(&mut HashMap<String, String>) -> T) -> T {
    TRUSTED.with_borrow_mut(|kept| {
        work(kept.get_or_insert_with(|| std::fs::read_to_string(file(handle)).ok().and_then(|text| serde_json::from_str(&text).ok()).unwrap_or_default()))
    })
}

fn save(handle: &AppHandle) {
    let text = with(handle, |kept| serde_json::to_string_pretty(kept).unwrap_or_default());
    let path = file(handle);
    let _ = std::fs::create_dir_all(path.parent().unwrap());
    if let Err(error) = std::fs::write(&path, text) {
        eprintln!("izin sertifikat tidak tersimpan: {error}");
    }
}

/// Host (tanpa port) dan sertifikat yang pernah diizinkan.
#[cfg(target_os = "linux")]
pub fn all(handle: &AppHandle) -> Vec<(String, String)> {
    with(handle, |kept| kept.iter().map(|(place, pem)| (host_of(place).to_string(), pem.clone())).collect())
}

pub fn trusted(handle: &AppHandle, url: &str, pem: &str) -> bool {
    let place = place_of(url);
    let (good, new) = with(handle, |kept| {
        let good = allows(kept, &place, pem);
        (good, good && kept.insert(place, pem.into()).is_none())
    });
    if new {
        save(handle);
    }
    good
}

fn allows(kept: &HashMap<String, String>, place: &str, pem: &str) -> bool {
    let own = der(pem);
    !own.is_empty() && kept.iter().any(|(known, pem)| host_of(known) == host_of(place) && der(pem) == own)
}

/// Situs ini dibuka dengan izin pengguna, bukan karena sertifikatnya dikenal.
pub fn excepted(handle: &AppHandle, url: &str) -> bool {
    url.starts_with("https://") && with(handle, |kept| kept.contains_key(&place_of(url)))
}

pub fn blocked(tab: &str) -> Option<Blocked> {
    BLOCKED.with_borrow(|all| all.get(tab).cloned())
}

pub fn block(tab: &str, url: &str, pem: String, reasons: Vec<&'static str>) {
    BLOCKED.with_borrow_mut(|all| all.insert(tab.into(), Blocked { url: url.into(), pem, reasons }));
}

pub fn clear(tab: &str) -> bool {
    BLOCKED.with_borrow_mut(|all| all.remove(tab).is_some())
}

/// Izinkan sertifikat yang sedang ditahan di tab ini. Yang sudah dicabut penerbitnya tidak bisa diizinkan.
pub fn accept(handle: &AppHandle, tab: &str, fingerprint_seen: &str) -> Option<Blocked> {
    // Halamannya bisa saja berganti sesaat sebelum tombolnya ditekan.
    let blocked = blocked(tab).filter(|b| !b.reasons.contains(&"revoked") && fingerprint(&b.pem) == fingerprint_seen && !der(&b.pem).is_empty())?;
    with(handle, |kept| kept.insert(place_of(&blocked.url), blocked.pem.clone()));
    save(handle);
    clear(tab);
    Some(blocked)
}

pub fn revoke(handle: &AppHandle, url: &str) {
    with(handle, |kept| {
        let place = place_of(url);
        let gone = kept.get(&place).map(|pem| der(pem)).unwrap_or_default();
        kept.retain(|known, pem| host_of(known) != host_of(&place) || der(pem) != gone);
    });
    save(handle);
}

pub fn forget(handle: &AppHandle) {
    with(handle, HashMap::clear);
    save(handle);
}

impl Blocked {
    #[cfg(target_os = "linux")]
    pub fn pem(&self) -> &str {
        &self.pem
    }
    pub fn describe(&self, handle: &AppHandle) -> Value {
        json!({
            "site": place_of(&self.url).trim_end_matches(":443"), "reasons": self.reasons, "fingerprint": fingerprint(&self.pem),
            "local": is_local(&self.url), "changed": excepted(handle, &self.url)
        })
    }
    /// Penjelasan untuk Pi, yang tidak bisa mengizinkannya sendiri.
    pub fn for_pi(&self) -> String {
        format!(
            "{} was not opened: its certificate is not trusted ({}). The user sees a warning in the browser panel, and only they can allow it there. Use action \"handoff\" to ask them, then read the page.",
            place_of(&self.url),
            self.reasons.join(", ")
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_addresses() {
        for url in ["https://192.168.1.10:8006/", "https://10.0.0.2", "https://127.0.0.1", "https://100.64.3.2", "https://pve", "https://pve.lan:8006", "https://nas.local", "https://[fd00::1]:8006/"] {
            assert!(is_local(url), "{url}");
        }
        for url in ["https://contoh.com", "https://8.8.8.8", "https://local.contoh.com", "https://192.168.1.10.contoh.com", "https://100.128.0.1", "bukan"] {
            assert!(!is_local(url), "{url}");
        }
    }

    #[test]
    fn places_keep_the_port() {
        assert_eq!(place_of("https://pve.lan:8006/#v1"), "pve.lan:8006");
        assert_eq!(place_of("https://www.contoh.com/a"), "www.contoh.com:443");
        assert_eq!(place_of("https://a@192.168.1.10:8006"), "192.168.1.10:8006");
    }

    #[test]
    fn allowed_on_any_port_of_the_same_host_only() {
        let pem = |body: &str| format!("-----BEGIN CERTIFICATE-----\n{body}\n-----END CERTIFICATE-----");
        let kept = HashMap::from([("pve.lan:8006".to_string(), pem("YWJj")), ("[fd00::1]:8006".to_string(), pem("YWJj"))]);
        assert!(allows(&kept, "pve.lan:8006", &pem("YWJj")) && allows(&kept, "pve.lan:8007", &pem("YWJj")) && allows(&kept, "[fd00::1]:443", &pem("YWJj")));
        assert!(!allows(&kept, "pve.lan:8006", &pem("ZGVm")) && !allows(&kept, "lain.lan:8006", &pem("YWJj")) && !allows(&kept, "pve.lan:8006", ""));
    }

    #[test]
    fn fingerprint_ignores_line_endings_and_chain() {
        let one = "-----BEGIN CERTIFICATE-----\nYWJj\n-----END CERTIFICATE-----\n";
        let two = "-----BEGIN CERTIFICATE-----\r\nYW\r\nJj\r\n-----END CERTIFICATE-----\r\n-----BEGIN CERTIFICATE-----\nZGVm\n-----END CERTIFICATE-----";
        assert_eq!(fingerprint(one), fingerprint(two));
        assert!(fingerprint(one).starts_with("BA:78:16:BF:8F:01:CF:EA"));
        assert!(der("kosong").is_empty());
    }
}
