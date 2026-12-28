# Unduhan Pi Desktop 0.14.0

Versi terbaru ada di cabang ini. Versi yang sudah dirilis, termasuk AppImage utuh, ada di [Releases](https://github.com/kaizeenn/pi-desktop/releases).

Baru di 0.14.0: Pi lebih hemat token, dan memakai browser bawaan hanya bila perlu. Atur di Pengaturan → Umum → Cara kerja Pi.

| Sistem | Berkas | Pasang |
|---|---|---|
| Windows 10/11 | [pi-desktop_0.14.0_windows_x64-setup.exe](https://github.com/kaizeenn/pi-desktop/raw/unduhan/pi-desktop_0.14.0_windows_x64-setup.exe) | Klik dua kali. Bila SmartScreen muncul: More info → Run anyway |
| Arch Linux | [pi-desktop-0.14.0-1-x86_64.pkg.tar.zst](https://github.com/kaizeenn/pi-desktop/raw/unduhan/pi-desktop-0.14.0-1-x86_64.pkg.tar.zst) | `sudo pacman -U pi-desktop-0.14.0-1-x86_64.pkg.tar.zst` |
| Ubuntu 24.04, Debian 13 | [pi-desktop_0.14.0_amd64.deb](https://github.com/kaizeenn/pi-desktop/raw/unduhan/pi-desktop_0.14.0_amd64.deb) | `sudo apt install ./pi-desktop_0.14.0_amd64.deb` |
| Linux lain | AppImage [bagian 1](https://github.com/kaizeenn/pi-desktop/raw/unduhan/pi-desktop_0.14.0_x86_64.AppImage.bagian1) dan [bagian 2](https://github.com/kaizeenn/pi-desktop/raw/unduhan/pi-desktop_0.14.0_x86_64.AppImage.bagian2) | Unduh keduanya, lalu gabungkan |

AppImage dibagi dua karena GitHub membatasi 100 MB per berkas. Gabungkan dengan:

```bash
cat pi-desktop_0.14.0_x86_64.AppImage.bagian1 pi-desktop_0.14.0_x86_64.AppImage.bagian2 > pi-desktop.AppImage && chmod +x pi-desktop.AppImage
```

pi dan Node.js harus sudah terpasang: `npm install -g @earendil-works/pi-coding-agent`. Di Windows juga Git for Windows.
