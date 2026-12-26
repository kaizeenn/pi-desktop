# Unduhan Pi Desktop 0.10.0

Paket lengkap tersedia di [Releases](https://github.com/kaizeenn/pi-desktop-clean/releases/tag/v0.10.0), termasuk [AppImage utuh](https://github.com/kaizeenn/pi-desktop-clean/releases/download/v0.10.0/pi-desktop_0.10.0_x86_64.AppImage). Berkas di cabang ini merupakan salinan cadangan.

| Sistem | Berkas | Pasang |
|---|---|---|
| Windows 10/11 | [pi-desktop_0.10.0_windows_x64-setup.exe](https://github.com/kaizeenn/pi-desktop-clean/raw/unduhan/pi-desktop_0.10.0_windows_x64-setup.exe) | Klik dua kali. Bila SmartScreen muncul: More info → Run anyway |
| Arch Linux | [pi-desktop-0.10.0-1-x86_64.pkg.tar.zst](https://github.com/kaizeenn/pi-desktop-clean/raw/unduhan/pi-desktop-0.10.0-1-x86_64.pkg.tar.zst) | `sudo pacman -U pi-desktop-0.10.0-1-x86_64.pkg.tar.zst` |
| Ubuntu 24.04, Debian 13 | [pi-desktop_0.10.0_amd64.deb](https://github.com/kaizeenn/pi-desktop-clean/raw/unduhan/pi-desktop_0.10.0_amd64.deb) | `sudo apt install ./pi-desktop_0.10.0_amd64.deb` |
| Linux lain | AppImage [bagian 1](https://github.com/kaizeenn/pi-desktop-clean/raw/unduhan/pi-desktop_0.10.0_x86_64.AppImage.bagian1) dan [bagian 2](https://github.com/kaizeenn/pi-desktop-clean/raw/unduhan/pi-desktop_0.10.0_x86_64.AppImage.bagian2) | Unduh keduanya, lalu gabungkan |

AppImage dibagi dua karena GitHub membatasi 100 MB per berkas. Gabungkan dengan:

```bash
cat pi-desktop_0.10.0_x86_64.AppImage.bagian1 pi-desktop_0.10.0_x86_64.AppImage.bagian2 > pi-desktop.AppImage && chmod +x pi-desktop.AppImage
```

pi dan Node.js harus sudah terpasang: `npm install -g @earendil-works/pi-coding-agent`. Di Windows juga Git for Windows.
