<div align="center">

<img src="src-tauri/icons/128x128@2x.png" width="96" alt="Logo Pi Desktop">

# Pi Desktop

**Coding agent [pi](https://github.com/earendil-works/pi) dalam aplikasi desktop, untuk Linux dan Windows.**

[Unduh](https://github.com/kaizeenn/pi-desktop/releases/latest) · [Cara pasang](#pasang) · [Pintasan](#pemakaian) · [Izin](#izin)

</div>

<img src="docs/gambar/beranda-malam.webp" alt="Beranda Pi Desktop dengan pemandangan malam">

pi adalah coding agent yang biasanya dipakai di terminal: ia membaca proyekmu, mengubah kode, dan menjalankan perintah.
Pi Desktop memberinya tampilan seperti aplikasi chat AI, dengan editor, browser, dan terminal di jendela yang sama.

pi tetap berjalan di komputermu sendiri, dengan model dan akun yang kamu pilih. Login, model, dan riwayatnya sama dengan pi di terminal,
jadi kamu bisa berpindah di antara keduanya kapan saja.

## Tampilan

### Percakapan
Setiap perubahan kode terlihat baris demi baris, langsung di percakapan. Perintah, pencarian, dan pemikiran Pi dilipat jadi satu baris, dan bisa dibuka kapan saja.

<img src="docs/gambar/percakapan.webp" alt="Pi mengubah kode, dengan baris yang dihapus dan ditambah">

### Browser yang bisa dipakai Pi
Kursor ungu menunjukkan apa yang sedang dituju Pi. Tekan **Ambil alih** kapan saja, misalnya untuk login, lalu kembalikan ke Pi.

<img src="docs/gambar/browser.webp" alt="Pi menggerakkan kursornya di sebuah situs">

### Editor ringan
Buka dan ubah file proyek tanpa pindah aplikasi, lengkap dengan pencarian, warna sintaks, dan perbandingan dengan Git.

<img src="docs/gambar/editor.webp" alt="Editor kode di samping percakapan">

### Dua percakapan berdampingan
Tarik sebuah tab ke kiri atau kanan untuk membagi layar.

<img src="docs/gambar/berdampingan.webp" alt="Dua percakapan terbuka berdampingan">

### Terminal dan izin

| Terminal sungguhan | Kamu yang memberi izin |
|---|---|
| <img src="docs/gambar/terminal.webp" alt="Terminal di bawah percakapan"> | <img src="docs/gambar/izin.webp" alt="Pi meminta izin sebelum menjalankan perintah"> |

### Pemandangan dan pet pilihanmu
Pegunungan, pantai, kota, salju, atau angkasa, masing-masing punya versi malam dan siang yang bergerak.
Temannya juga bisa diganti: kucing, anjing, kelinci, rubah, panda, pinguin, katak, atau robot. Pilih di **Pengaturan → Tampilan**.

<img src="docs/gambar/pemandangan.webp" alt="Beranda dengan pemandangan pantai, kota, salju, dan angkasa">

### Mode terang

<img src="docs/gambar/beranda-siang.webp" alt="Beranda dengan pemandangan siang">

## Fitur

- **Banyak percakapan sekaligus**, masing-masing dengan proyek dan modelnya sendiri.
- **Model apa saja** yang didukung pi, ditambah provider kustom lewat Pengaturan.
- **Tiga mode izin**: Tanya dulu, Izinkan edit, dan Otomatis, dengan daftar perintah yang selalu boleh atau selalu ditolak.
- **Pratinjau file**: gambar, PDF, Word, Excel, PowerPoint, Markdown, video, dan audio.
- **Lepas file** ke percakapan untuk melampirkannya.
- **Extension, skill, MCP, dan prompt tersimpan** diatur dari Pengaturan.
- **Bahasa Indonesia dan Inggris**, tema gelap dan terang.

## Pasang

Paket lengkap tersedia di [halaman Releases](https://github.com/kaizeenn/pi-desktop/releases/latest), termasuk AppImage utuh yang tidak perlu digabung. Salinan paket dan AppImage dua bagian tersedia di [cabang `unduhan`](https://github.com/kaizeenn/pi-desktop/tree/unduhan).

| Sistem | Berkas | Cara |
|---|---|---|
| Windows 10/11 | `Pi.Desktop_<versi>_x64-setup.exe` | Klik dua kali. Terpasang untuk akunmu, tanpa hak admin, dengan pintasan Start Menu dan penghapus di Pengaturan Windows. |
| Arch Linux | `pi-desktop-<versi>-1-x86_64.pkg.tar.zst` | `sudo pacman -U <berkas>` |
| Ubuntu 24.04, Debian 13 | `pi-desktop_<versi>_amd64.deb` | `sudo apt install ./<berkas>` |
| Linux lain | `pi-desktop_<versi>_x86_64.AppImage` | Beri izin jalan, lalu buka |

Installer Windows belum ditandatangani, jadi SmartScreen menampilkan peringatan: pilih **More info → Run anyway**.
Di Windows, pi juga butuh [Git for Windows](https://git-scm.com/download/win) untuk menjalankan perintah.

## Pemakaian

pi harus sudah terpasang (Node.js 22.19 atau lebih baru):

```bash
npm install -g @earendil-works/pi-coding-agent
```

Login, model, prompt, extension, MCP, dan riwayat memakai `~/.pi/agent`, sama dengan pi di terminal.
Preferensi tampilan dan aturan izin disimpan di `~/.config/dev.pigui.desktop/settings.json` (Windows: `%APPDATA%\dev.pigui.desktop`).

| Tombol | Fungsi |
|---|---|
| Ctrl+N, Ctrl+T | Percakapan baru |
| Ctrl+K | Cari judul dan isi percakapan |
| Ctrl+, | Pengaturan |
| Ctrl+W | Tutup tab |
| Ctrl+Tab, Ctrl+1–9 | Pindah tab |
| Ctrl+\\ | Bagi layar atau kembali ke satu layar |
| Tarik tab atau percakapan ke kiri/kanan | Tampilkan berdampingan dengan tab yang aktif |
| Ctrl+` | Tampilkan atau sembunyikan terminal |
| Ctrl+Shift+` | Terminal baru |
| Ctrl+Shift+C / Ctrl+Shift+V | Salin / tempel di terminal |
| Ctrl+Shift+B | Buka atau tutup browser |
| Ctrl+L, F5, Alt+←/→ | Alamat, muat ulang, mundur/maju (di browser) |
| Ctrl+T, Ctrl+W, Ctrl+Tab | Tab baru, tutup, pindah tab (saat kursor di browser) |
| Ctrl+P | Cari dan buka file proyek (`app.ts:20` langsung ke baris 20) |
| Ctrl+S | Simpan file yang sedang tampil |
| Ctrl+F, Ctrl+Z, Ctrl+Shift+Z | Cari dan ganti, urungkan, ulangi (di editor) |
| Ctrl+B | Tampilkan atau sembunyikan panel samping |
| Enter / Shift+Enter | Kirim / baris baru |
| Esc | Tutup menu atau panel, lalu hentikan pi |

Ctrl+N, Ctrl+K, dan Ctrl+, bisa diganti di Pengaturan → Pintasan dan Tentang.

## Izin

| Mode | Edit file | Perintah |
|---|---|---|
| Tanya dulu | ditanyakan | ditanyakan |
| Izinkan edit | langsung | ditanyakan |
| Otomatis | langsung | langsung |

Daftar **Selalu ditolak** mengalahkan semua mode, dan **Selalu boleh** hanya berlaku untuk perintah yang sama persis.

Panel browser juga menampilkan file: gambar, PDF, Word, Excel/ODS/CSV, PowerPoint, Markdown, kode, video, dan audio. Buka lewat kolom alamat,
**Buka file…**, dengan melepas file ke panelnya, atau dengan mengklik nama file di jawaban Pi. `.doc`, `.odt`, dan tata letak PowerPoint butuh LibreOffice.

Saat Pi memakai browser, kursor ungu bertanda **Pi** menunjukkan apa yang ia tuju. Ia bisa mengklik, mengarahkan mouse, dan menyeret; mouse milikmu tidak ikut bergerak.
Pi memakai browser hanya bila tugasnya butuh halaman web, dan sesudah tiap tindakan hanya menerima bagian yang berubah. Di Pengaturan → Umum → Cara kerja Pi kamu bisa membuatnya hanya jalan bila diminta, mematikannya, atau mengatur mode **Hemat token**.
Browser bawaan ditanyakan per situs, kecuali di mode Otomatis. Setelah membuka sebuah situs disetujui, Pi boleh membacanya tanpa bertanya;
**Izinkan di situs ini** berlaku untuk semua tindakan sampai aplikasi ditutup.
Situs dengan sertifikat buatan sendiri, seperti Proxmox, router, atau NAS, ditahan dulu dengan peringatan. **Tetap buka** mengizinkan sertifikat itu di alamat itu saja, dan bisa dicabut dari menu titik tiga. Pi tidak bisa mengizinkannya sendiri. Login situs disimpan di `~/.local/share/dev.pigui.desktop/browser`.
Aturan ini untuk Pi; perintah yang kamu ketik sendiri di terminal tidak dibatasi.
Ini bukan sandbox. Aturan membandingkan teks, tool baca tidak dibatasi, dan perintah yang diizinkan berjalan dengan hak akses akunmu.
Isi `.pi/` di sebuah proyek hanya dimuat bila foldernya ada di **Folder tepercaya**.

## Pengembangan

Mesinnya Rust (Tauri 2), tampilannya React mengikuti [DESIGN.md](DESIGN.md). Tiap tab menjalankan satu proses `pi --mode rpc`.

Paket Ubuntu/Debian yang dibutuhkan selain Rust dan Node.js:

```bash
sudo apt install libwebkit2gtk-4.1-dev librsvg2-dev build-essential
```

```bash
npm install
npm run dev
```

Tes unit dan tes ujung ke ujung (butuh `webkit2gtk-driver` dan `xvfb`):

```bash
cargo test --manifest-path src-tauri/Cargo.toml
```

```bash
npx tauri build --debug --no-bundle && xvfb-run -a dbus-run-session npm run test:e2e
```

Paket `.deb` dan AppImage:

```bash
npm run build
```

Kode yang berbeda per sistem ada di `src-tauri/src/{browser,os,terminal,crash}/`. Paket Arch dibuat dengan
`makepkg -si` di `packaging/arch`. Installer Windows dibuat `npm run build` di Windows. Keduanya juga dibuat dan diuji
oleh GitHub Actions: jalankan alur **Windows** atau **Arch**, lalu ambil hasilnya di bagian Artifacts.

AppImage membawa codec dari mesin yang membangunnya, jadi butuh `gstreamer1.0-plugins-{base,good,bad}`,
`gstreamer1.0-libav`, dan `gstreamer1.0-alsa`.

Bila aplikasi berhenti mendadak, catatannya ada di `~/.local/share/dev.pigui.desktop/crash.log`.

## Kredit

Fitur model kustom mengikuti aturan dan format extension
[better-custom](https://github.com/ratatulieoi/better-custom) (MIT, © 2026 ratatulieoi).
