# Pi Desktop · Panduan desain untuk AI dan pengembang

**Acuan visual v0.1.0** · React 19 · Tauri 2 · Rust · WebKitGTK di Linux, WebView2 di Windows  
Berlaku untuk paket `Pi-Desktop-Tauri2-React.zip`. Simpan dokumen ini di akar proyek, sejajar dengan `package.json`. Semua jalur di bawah relatif terhadap folder itu.

Jika kamu hanya menerima dokumen ini, gunakan uraian dan ukuran di bawah untuk merancang antarmuka. Minta aset asli bila perlu mereproduksi logo, ilustrasi, atau maskot secara tepat. Bedakan rancangan dari hasil yang sudah kamu lihat dan uji.

## Baca ini sebelum mengubah antarmuka

Pi Desktop adalah ruang kerja untuk berdiskusi, membaca kode, dan mengendalikan tindakan agen. **Tab baru menyambut pengguna dengan suasana senja. Setelah pesan pertama, percakapan mengambil seluruh perhatian.** Pertahankan perbedaan dua keadaan ini setiap kali menambah fitur.

1. Baca permintaan pengguna dan periksa komponen yang akan diubah. Jika pengguna meminta perubahan tertentu, terapkan sebatas itu dan pertahankan keputusan lain dalam dokumen ini.
2. Buka `src/PiDesktop.jsx`, aturan terkait di `src/ui.css`, lalu bagian yang relevan di `src/controller.js`. Cocokkan **aturan CSS terakhir yang berlaku** untuk ukuran layar tersebut. Beberapa selector muncul lebih dari sekali.
3. Pakai komponen, ikon, variabel warna, dan perilaku yang sudah ada. Jika nama berkas berbeda di repo tujuan, cari berdasarkan fungsi atau selector. Pertahankan integrasi Pi yang sudah bekerja.
4. Periksa hasil dengan daftar uji di bagian akhir. Jika ada keputusan desain baru yang disetujui, perbarui panduan ini dan kode dalam perubahan yang sama.

### Lima keputusan yang harus tetap terlihat

- **Navigasi.** Tombol tetap di kiri bawah adalah **Pengaturan** dengan ikon roda gigi. Tempatkan **Model dan provider** di dalamnya. Pemilih model tetap ada di kolom pesan.
- **Komposisi.** Pusatkan sapaan, maskot, dan kolom pesan terhadap ruang chat yang tersisa setelah panel samping. Saat panel berubah lebar, ketiganya tetap satu sumbu.
- **Identitas.** Gunakan logo π, panorama pegunungan senja, kucing piksel lavender, dan bintang halus yang sudah tersedia. Teks, ikon fungsi, dan kode tetap tajam dengan bentuk modern.
- **Fokus.** Selama percakapan, sembunyikan panorama, maskot, sapaan, dan empat aksi cepat. Pertahankan tab, kolom pesan, status proyek, dan akses izin.
- **Kejujuran.** Bedakan data contoh, proses aktif, keputusan izin, dan hasil eksekusi. Status **Diizinkan** hanya menjelaskan keputusan izin. Tampilkan keberhasilan eksekusi sesudah hasil nyata diterima.

## 1. Susunan ruang kerja

### Patokan desktop

Gunakan jendela **1360 × 860 px** dengan sidebar terbuka, panel kanan tertutup, tema Gelap, aksen Lavender, font chat 16 px, lebar Standar, dan kerapatan Lega. Ini ukuran awal di `src-tauri/tauri.conf.json`. Batas minimum jendela adalah 660 × 525 px.

| Area | Ukuran dan posisi | Isi dan perilaku |
| --- | --- | --- |
| `#sidebar` | Lebar `clamp(250px, 19.3vw, 296px)`, tinggi penuh, garis kanan 1 px | Logo dan tombol lipat, Percakapan baru, Cari percakapan, Proyek, Terbaru, kemudian Pengaturan. Hanya daftar tengah yang bergulir. |
| `#top` | Tinggi 52 px, tepat di atas ruang kerja | Tab, tombol tambah, ruang fleksibel, tema, terminal, dan detail proyek. Tab aktif memakai `--l2` dan ikon aksen. |
| `#center` | Mengisi sisa ruang, `container-type: inline-size` | Memuat ilustrasi, sambutan atau percakapan, kolom pesan, dan bilah status. |
| `#dock` dan `#thread article` | Lebar `min(var(--width), 86%, 100% - 44px)`, rata tengah | Tepi kolom pesan sejajar dengan kolom jawaban. Lebar Ringkas 660 px, Standar 800 px, Lebar 1024 px. |
| `#status` | Tinggi 46 px, padding horizontal 20 px | Folder dan cabang Git di kiri. Persentase konteks dan cincin 14 px di kanan. |
| `#panel` | Lebar `min(315px, 90vw)`, garis kiri 1 px | Detail proyek, dengan tombol tutup. |

**Pemeriksaan cepat.** Pada ukuran acuan, sidebar sekitar 262 px. Sumbu tengah chat berada di x ≈ 811 px. Kolom pesan selebar 800 px dimulai di x ≈ 411 px dan berakhir di x ≈ 1211 px. Jika kolom berpusat di x = 680 px, periksa apakah penempatan keliru memakai lebar jendela penuh. Angka ini untuk membandingkan hasil, jangan memasukkannya sebagai koordinat tetap.

### Tab baru

Dari atas ke bawah, pengguna melihat langit malam, kucing di batas bawah pemandangan, sapaan, kolom pesan, lalu aksi cepat. Sisakan ruang kosong sebelum bilah status.

- Gunakan `src/senja.png` berukuran 2172 × 724. Pertahankan bulan sabit di kiri, lembah dan gunung di tengah, kabin hangat di kanan. Ilustrasi dimulai di bawah tab dan hanya memenuhi lebar `#center`.
- Pada desktop, tinggi `#scene` adalah `clamp(200px, 43vh, 750px)`. Masker vertikal pada `#sky` melemah dari 25% hingga transparan pada 99%. Tepi bawah menyatu ke `--bg` tanpa garis potong. Dekorasi memakai `pointer-events: none` dan `aria-hidden`.
- Pertahankan `#studio` dengan jarak atas `clamp(86px, min(32.5vh, 100vh - 465px), 660px)`. Lebar tombol maskot `clamp(82px, 10.8vh, 114px)`. Sapaan berjarak 10 px di bawahnya.
- Tampilkan **Selamat malam, Michael** dalam satu baris bila ruang cukup. Hanya nama pengguna yang memakai aksen. Michael adalah nama contoh di pratinjau. Jika profil asli tersedia, gunakan nama profil dan tangani nama panjang.
- Jarak sapaan ke kolom pesan `clamp(22px, 3.8vh, 40px)`. Urutan aksi cepat di bawah kolom ialah **Tinjau kode**, **Cari bug**, **Buat dokumentasi**, **Cari ide**. Klik mengisi draf yang masih bisa diedit. Pengguna menentukan kapan mengirimnya.
- Saat ilustrasi dimatikan, pusatkan kembali sambutan dan kolom pesan. Preferensi animasi terpisah dari preferensi ilustrasi.

### Percakapan aktif

Setelah ada pesan, `#center` mendapat kelas `talking`. `#thread` menjadi area gulir utama. Letakkan kolom pesan di bawah riwayat dan tepat di atas bilah status. Saat kembali ke tab kosong, pulihkan sambutan dan draf tab tersebut.

| Elemen | Perlakuan |
| --- | --- |
| Pesan pengguna | Rata kanan, lebar maksimum 84%, latar `--tint`, padding 11 × 17 px, radius searah jarum jam 18 / 18 / 5 / 18 px. |
| Jawaban Pi | Rata kiri langsung di atas kanvas. Awali dengan logo π 24 px, label Pi, lalu nama model atau **Simulasi lokal**. Sediakan Salin dan Edit pesan. |
| Kode dan perubahan | Pakai `.codeCard` dengan radius 14 px. Kepala memakai `--surface`, isi memakai `--rail`. Letakkan nama file, jumlah perubahan, dan Salin di kepala. Pertahankan simbol `+` dan `−` selain warna. |
| Teks panjang | Paragraf boleh membungkus dengan `overflow-wrap: anywhere`. Pertahankan indentasi kode. Gulir horizontal dibatasi di `pre`. |
| Proses berjalan | Tampilkan **Pi sedang berpikir…** di baris jawaban. Kirim berubah menjadi Hentikan di lokasi yang sama. Cegah pengiriman ganda di tab tersebut. |
| Terhenti atau gagal | Akhiri indikator proses, pulihkan Kirim dan pertahankan isi pesan. Beri keterangan singkat serta jalan untuk mengedit atau mencoba lagi. |

## 2. Warna, tipografi, dan bentuk

### Variabel warna

Pilih variabel berdasarkan peran elemen. Nilai heksadesimal berikut menjadi patokan saat memeriksa kode. Komponen baru membaca `var(--…)` agar mengikuti tema.

| Variabel | Gelap | Terang | Fungsi |
| --- | --- | --- | --- |
| `--bg` | `#101015` | `#fafaff` | Kanvas utama |
| `--rail` | `#15151c` | `#f2f1f9` | Sidebar, grup pengaturan, isi kartu kode |
| `--bar` | `#14141b` | `#efeff7` | Baris tab |
| `--surface` | `#1d1d27` | `#fff` | Kolom pesan, dialog kecil, menu |
| `--l2` | `#24242f` | `#f3f2fa` | Tab aktif, pemberitahuan singkat |
| `--field` | `#17171f` | `#f7f6fc` | Kolom formulir |
| `--fg` | `#f3f2fb` | `#1d1c29` | Judul dan informasi utama |
| `--text` | `#d2d1e0` | `#353344` | Teks kontrol dan navigasi |
| `--sub` | `#9e9dae` | `#626073` | Deskripsi, placeholder, ikon sekunder |
| `--dim` | `#89889c` | `#706d82` | Label kelompok dan pintasan |
| `--line` | `#ffffff14` | `#231b4215` | Pemisah halus |
| `--line2` | `#ffffff21` | `#231b4226` | Batas kontrol dan dialog |
| `--hover` | `#ffffff0a` | `#30155e0a` | Sorotan netral saat penunjuk berada di atas elemen |
| `--on` | `#20192b` | `white` | Teks dan ikon di atas aksen solid |
| `--shade` | `#06040e44` | `#19103712` | Bayangan lembut |

**Aksen.** `apply()` di `src/controller.js` mengatur `--accent`. `--tint` mencampur 12% aksen dengan transparansi. Pakai aksen solid untuk Kirim, tombol utama, dan sakelar aktif. Pilihan navigasi menggunakan tinta aksen pada latar tipis. Warna status memiliki makna sendiri.

| Palet | Lavender | Langit | Mint | Mawar | Jingga |
| --- | --- | --- | --- | --- | --- |
| Gelap | `#c1a6ff` | `#94beff` | `#70dbbd` | `#ffadb9` | `#ffbf83` |
| Terang | `#7954c7` | `#2d65c5` | `#14745e` | `#b23965` | `#ac5818` |

### Tipografi dan ikon

| Peran | Spesifikasi |
| --- | --- |
| Antarmuka | Inter lokal dari `src/400Regular.woff` dan `src/700Bold.woff`, lalu `system-ui, sans-serif`. Dasar 14 px, tinggi baris 1,45 dan jarak huruf −0,018 em. |
| Sapaan | `clamp(30px, 3.55cqw, 42px)`, bobot 500, tinggi baris 1,2 dan jarak huruf −0,044 em. |
| Pengaturan | Judul halaman 22 px, judul kelompok 15 px, label kontrol 14 px, keterangan 13 px, metadata 12 px. |
| Percakapan | `--font` bawaan 16 px, rentang 13–22 px. Tinggi baris jawaban 1,68 atau 1,46 dalam mode Rapat. Kolom pesan memakai 1,55. |
| Kode | `SFMono-Regular, Consolas, monospace`, 14 px, jarak huruf normal. Tinggi baris 1,8 dalam kartu dan 1,55 dalam editor. |

Gunakan logo `public/pi.svg` dan ikon dari `src/icons.js`. Ikon fungsi memakai `viewBox="0 0 24 24"`, `currentColor`, garis 1,72 dan ujung membulat. Ukuran umum 16–18 px, chevron 14 px. Pertahankan bentuk piksel di `mascot()`. Hindari emoji pengganti ikon, efek kaca di seluruh layar, dan cahaya neon pada setiap kontrol.

## 3. Pola komponen dan interaksi

| Kebutuhan | Gunakan | Aturan |
| --- | --- | --- |
| Navigasi | `.link`, `.hrow`, `.cut` | Baris 39 px, radius 10 px. Tombol navigasi utama 42 px. Riwayat menampilkan tujuh percakapan terbaru, lalu **Lihat semua**. Judul panjang memakai elipsis. |
| Pindah konteks | `.tab` | Tinggi 36 px, lebar maksimum 210 px, radius 9 px. Tombol tutup terpisah dari tombol pilih. Tutup tab mempertahankan percakapan yang sudah berisi pesan dalam riwayat. |
| Aksi utama dan sekunder | `.primary`, `.soft`, `.danger` | Tinggi minimum 36 px, padding 8 × 14 px. Gunakan satu aksi utama per kelompok. Sisihkan merah solid untuk konfirmasi tindakan destruktif. |
| Tombol ikon | `Button` dan `Icon` atau `tool()` | Target dasar 32 × 32 px. Beri nama aksesibel dan petunjuk singkat. Sediakan akses lewat keyboard dan sentuhan. |
| Pilih satu opsi | `choice()` atau `#float` | Gunakan select untuk pengaturan dan menu dekat pemicu untuk pilihan cepat. Beri tanda centang pada pilihan aktif. Bintang menandai favorit. |
| Biner | `toggle()` | Sakelar 37 × 22 px dengan kenop 16 px. Sinkronkan posisi, warna, dan `aria-checked`. |
| Konfirmasi atau formulir kecil | `#modal` | Lebar `min(485px, 94vw)`, radius 20 px. Sampaikan objek serta akibat tindakan. Batal di kiri dan aksi yang spesifik di kanan. |
| Umpan balik singkat | `#notice` | Tengah bawah, tampil sekitar 3,2 detik. Untuk kesalahan yang memerlukan tindakan, tampilkan juga penjelasan di dekat kontrol terkait. |

### Kolom pesan

Pertahankan satu `Composer` di kedua keadaan. Draf, lampiran, pilihan model, tingkat berpikir, dan status sibuk mengikuti tab. Model bawaan dan tingkat berpikir bawaan dipakai saat membuat tab baru. **Mode izin berlaku global** dalam versi ini. Jika lingkup itu berubah, jelaskan kepada pengguna sebelum memperbarui perilakunya.

- Bentuk luar `#composer` memakai radius 22 px, garis 1 px, padding atas 20 px, sisi 17 px, bawah 14 px. Sorotan aksen tipis muncul melalui `:focus-within`. Tinggi teks bertambah sampai 156 px, kemudian bergulir di dalamnya.
- Baris atas berisi label lampiran yang bisa dilepas dan area ketik. Placeholder bawaan berbunyi “Tulis pesan untuk Pi, atau ketik / untuk perintah...”.
- Baris kontrol dari kiri ke kanan memuat **Tambah**, pemisah, **Mode izin**, ruang fleksibel, **Model**, **Tingkat berpikir**, lalu **Kirim** berbentuk lingkaran 36 px. Tempatkan fungsi lampiran baru di menu Tambah.
- Empat aksi cepat memakai `.quick` setinggi 37 px, radius 20 px, jarak 10 px, dan margin atas kelompok 22 px. Ikon kode mengikuti aksen. Ikon bug berwarna koral, dokumen biru, dan ide kuning hangat.
- Saat pesan kosong tanpa lampiran, klik Kirim memfokuskan area ketik. Ketika menu `/` terbuka, pemilihan prompt mengisi draf terlebih dahulu.

### Keyboard dan aksesibilitas

- Pintasan awal ialah `Ctrl+N` untuk percakapan baru, `Ctrl+K` untuk pencarian dan `Ctrl+,` untuk Pengaturan. Tampilkan pintasan dari preferensi pengguna. Pastikan semua tindakan juga dapat dicapai melalui tombol.
- Pada mode Kirim pesan, `Enter` mengirim dan `Shift+Enter` menambah baris. Pada mode Baris baru, gunakan `Ctrl+Enter` untuk mengirim. Jangan kirim saat input masih dalam proses komposisi IME.
- Gunakan panah atas dan bawah di menu pilihan. `Esc` menutup lapisan aktif terlebih dahulu. Kembalikan fokus ke pemicu ketika masih tersedia.
- Pertahankan fokus keyboard yang jelas. Standar `:focus-visible` memakai garis aksen 2 px dengan offset 2 px. Kontrol dalam kelompok boleh memakai `:focus-within` yang setara.
- Gunakan `role="log"` untuk riwayat, `role="status"` untuk pemberitahuan, dan `aria-live="polite"` untuk pratinjau izin. Uji teks panjang, fokus, kontras dan kontrol tanpa hover di kedua tema.

## 4. Pengaturan

Buka `#prefs` sebagai dialog di atas ruang kerja. Tab dan draf yang ditinggalkan tetap utuh. Ukuran desktop `min(976px, 94vw)` × `min(736px, 91dvh)`, radius 22 px, latar belakang diredupkan dan diburamkan 6 px. Navigasi kiri 254 px dengan kolom pencarian. Judul halaman dan tombol tutup tetap terlihat ketika isi bergulir.

Susun setiap halaman dengan judul, satu kalimat penjelas, lalu beberapa kelompok pengaturan. Gunakan `group()` dan `row()`. Label dan deskripsi di kiri, kontrol di kanan. Grup memakai `--rail`, radius 15 px, padding horizontal 18 px, dan garis tipis antarbaris. Perubahan preferensi langsung diterapkan. Formulir penambahan item mempunyai aksi Simpan atau Tambah.

| Indeks | Kelompok | Halaman | Isi dan batas pratinjau |
| --- | --- | --- | --- |
| 0 | Preferensi | Umum | Folder bawaan, pulihkan tab terakhir, perilaku Enter, bahasa Indonesia atau Inggris. Pemilihan folder memakai jalur contoh. |
| 1 | Preferensi | Tampilan | Terang, Gelap, Ikut sistem, lima aksen, pemandangan, pet, animasi, ukuran huruf, lebar chat, Lega atau Rapat. |
| 2 | Preferensi | Model dan provider | Model dan tingkat berpikir bawaan, favorit, model kustom. Login dan API key memakai data contoh. |
| 3 | Preferensi | Izin dan keamanan | Mode izin, uji perintah, Selalu boleh, Selalu ditolak, folder tepercaya. |
| 4 | Preferensi | Notifikasi | Selesai, butuh izin, gagal, suara, dan contoh pemberitahuan di aplikasi. |
| 5 | Kemampuan Pi | Instruksi | Pilihan global atau proyek. Edit draf dan unduh `AGENTS.md`. Berkas asli tetap utuh. |
| 6 | Kemampuan Pi | Extension dan skill | Daftar, pasang, aktifkan, nonaktifkan, hapus. Operasi mengubah daftar lokal. |
| 7 | Kemampuan Pi | MCP | Server, alamat, status, sambungkan dan putuskan. Koneksi disimulasikan. |
| 8 | Kemampuan Pi | Prompt tersimpan | Tambah, edit, hapus dan panggil perintah `/`. Tolak nama ganda atau berisi spasi. |
| 9 | Aplikasi | Pemakaian | Token dan biaya menurut hari, model, proyek. Tandai angka sebagai data contoh. |
| 10 | Aplikasi | Data | Lokasi penyimpanan, ekspor JSON dan pembersihan riwayat. Tampilkan jumlah percakapan sebelum menghapus. |
| 11 | Aplikasi | Pintasan dan Tentang | Ubah atau pulihkan pintasan, lihat versi pratinjau dan status sambungan Pi. Pemeriksaan pembaruan memerlukan integrasi. |

**Saat menambah pengaturan**, pilih halaman yang sesuai lebih dulu. Untuk sakelar, tambahkan nilai awal di `defaults`, siapkan nilai cadangan untuk preferensi lama, gunakan `row()` bersama `toggle()`, hubungkan melalui `settingAction()` dan `apply()` bila berdampak visual, lalu lengkapi `src/i18n.js`. Jika menambah halaman, selaraskan `pages`, `navGroups`, urutan fungsi pada `renderPage()`, dan seluruh rujukan indeks seperti `openPrefs(3)`. Uji pencarian dan pintasan menuju halaman itu.

### Keputusan izin yang bisa diuji

Di **Pengaturan → Izin dan keamanan**, letakkan kolom Uji perintah setelah mode izin. Tampilkan ikon, keputusan, dan alasan singkat dalam satu kelompok. Hasil awal berikut memakai mode **Tanya dulu** dengan daftar contoh bawaan.

| Masukan uji | Hasil | Penanda gelap / terang |
| --- | --- | --- |
| `git status` atau `git diff` | Diizinkan, karena cocok persis dengan daftar Selalu boleh | Centang · `#82dcbd` / `#117459` |
| `git log` atau `git status --short` | Perlu izin, karena belum ada kecocokan persis | Perisai · `#ffc68f` / `#b15a0d` |
| `git reset --hard` | Ditolak, termasuk saat mode Otomatis aktif | Silang · `#f78c9a` / `#b42942` |
| Kosong | Tampilkan petunjuk untuk mengetik perintah | Teks sekunder |

Pemeriksaan contoh memangkas spasi tepi, lalu memeriksa penolakan, izin eksplisit, mode otomatis, dan terakhir kebutuhan persetujuan. Penolakan selalu menang saat dua daftar bertentangan. Dalam chat, status **Perlu izin** menghadirkan **Izinkan sekali**, **Tolak**, dan **Atur izin**. Izin sekali tidak mengubah daftar permanen.

**Batas integrasi.** Kolom uji hanya membandingkan teks. Di Tauri, akhiran **Rust** muncul setelah hasil `pi_preview_rule` cocok dengan pratinjau lokal. Jangan mengeksekusi masukan dari kolom ini. Otorisasi tindakan nyata tetap menjadi tanggung jawab backend Pi.

## 5. Gerak dan ukuran jendela

Gerak harus membantu pengguna mengenali perubahan. Batasi animasi pada elemen yang sedang berubah agar teks lain tetap stabil.

| Pemicu | Respons acuan |
| --- | --- |
| Penunjuk, tekan, fokus | Transisi warna 160 ms, transformasi 180 ms, skala saat tekan 0,975. Aksi cepat naik 2 px saat disorot. |
| Buka menu atau dialog | Muncul selama 180 ms, dari posisi 6 px lebih rendah. Sidebar bergeser 280 ms. |
| Masuk tab baru | Sambutan muncul 440 ms. Bintang berpendar 4,8 detik per siklus. Dua meteor memakai siklus 13 detik dengan jeda awal 1 dan 7 detik. |
| Maskot diam atau disentuh | Berkedip setiap 5,8 detik, ekor bergerak dalam siklus 2,9 detik. Kepala miring ketika disorot dan menunduk sedikit ketika ada teks. |
| Pesan pertama | Sembunyikan dekorasi, munculkan riwayat selama 280 ms, dan pertahankan fokus di area ketik. |

Hormati `prefers-reduced-motion: reduce` dan `body.still`. Untuk animasi baru yang dipicu lewat JavaScript, periksa kedua kondisi itu juga. Dalam keadaan statis, status sibuk dan hasil tindakan tetap harus terbaca.

### Bedakan ukuran jendela dan lebar ruang chat

Gunakan `@media` untuk kerangka jendela dan `@container` untuk isi `#center`. Panel kanan dapat mempersempit chat meskipun jendela masih lebar.

| Kondisi | Perubahan yang dipertahankan |
| --- | --- |
| Jendela ≤ 1100 px | Panel kanan melapisi konten sehingga kolom chat tetap lega. |
| Jendela ≤ 860 px | Navigasi Pengaturan menyempit menjadi 219 px. |
| Jendela ≤ 800 px | Sidebar menjadi panel geser dengan lebar `min(85vw, 300px)`. Chat dan kolom pesan menyisakan 16 px per sisi. |
| Jendela ≤ 730 px | Pengaturan memenuhi jendela. Pilihan halaman menjadi deretan horizontal yang bisa digulir. |
| Jendela ≤ 600 px | Tampilkan satu tab aktif dan tombol daftar tab. Ini juga berlaku pada pratinjau browser sempit. |
| Ruang chat ≤ 780 px | Padatkan jarak kontrol dan gunakan label 13 px. |
| Ruang chat ≤ 630 px | Ringkas izin dan tingkat berpikir menjadi ikon berlabel aksesibel. Pertahankan nama model dan Kirim. Aksi cepat menjadi kisi 2 × 2. Radius kolom pesan 18 px. Latar memakai `background-size: 145% 85%` dan `background-position: 68% 0` agar bulan dan kabin tetap terlihat. |
| Ruang chat ≤ 360 px | Batasi lebar model hingga 41% dan padatkan jarak. Hindari gulir horizontal halaman. |
| Tinggi jendela ≤ 680 px | Perkecil maskot dan ruang vertikal. Pastikan kolom pesan tetap dapat dicapai. |

## 6. Petunjuk implementasi untuk agen

| Perubahan | Periksa dahulu |
| --- | --- |
| Kerangka, tab, sapaan, chat dan kontrol | `src/PiDesktop.jsx`, khususnya `Sidebar`, `Tabs`, `Scene`, `Welcome`, `Thread`, `Response`, `Composer` dan `StatusBar` |
| Tema, geometri, gerak, ukuran adaptif | `src/ui.css` dan `apply()` dalam `src/controller.js` |
| Aksi, menu, draf, persistensi, dialog dan 12 halaman | `src/controller.js`, khususnya `mountWorkspace()`, `runAction()`, `renderPage()` dan `settingAction()` |
| Ikon, maskot dan bahasa | `src/icons.js` serta `src/i18n.js` |
| Kontrak React dan Rust | `src/PiDesktop.d.ts`, `src/bridge.js`, `src-tauri/src/main.rs` |
| Pratinjau izin | `src/permission.js`, `src/permission.test.js` dan `src-tauri/src/permission.rs` |

- **Hormati batas komponen.** React mengelola layar utama. Controller menggunakan `data-do` dan elemen DOM seperti `#prefs`, `#page`, `#modal`, `#float` dan `#notice`. Pertahankan ID dan nama aksi selama migrasi. Gunakan satu `PiDesktop` per jendela karena CSS dan selector bersifat global.
- **Pertahankan data.** Pratinjau memakai `pi.studio.preview.v1` di penyimpanan lokal. Hindari menghapus preferensi, tab, atau riwayat pengguna saat mengubah tampilan. Nama proyek, model, folder, sapaan, cabang `main`, dan persentase konteks di paket adalah contoh.
- **Pisahkan UI dari mesin Pi.** `onSend(request, signal)` mengembalikan `Promise<string>`. Tanpa callback, respons bersifat simulasi. Lampiran pratinjau hanya menyimpan hingga lima nama berkas. Pembatalan di UI mengabaikan hasil terlambat. Penghentian proses backend memerlukan dukungan tersendiri.
- **Jaga konten dinamis.** Gunakan interpolasi teks React atau `esc()` pada templat DOM. Jangan menyisipkan pesan atau keluaran alat sebagai HTML mentah. Pertahankan aset lokal dan fallback untuk popover serta `color-mix()`.
- **Jaga bahasa.** Gunakan kalimat Indonesia singkat dengan kata kerja yang menjelaskan akibat tindakan. Sediakan padanan Inggris untuk label baru, termasuk nama aksesibel. Pertahankan isi pesan, kode, nama file, dan jalur pengguna.

### Contoh keputusan saat ada fitur baru

Jika diminta **“Tambahkan pengaturan untuk menyembunyikan cabang Git”**, letakkan sakelar **Tampilkan cabang Git** di Tampilan. Pertahankan perilaku lama sebagai nilai awal. Saat dimatikan, sembunyikan teks cabang dan pemisahnya sekaligus. Folder tetap di kiri, konteks tetap di kanan. Uji kedua tema, lebar minimum, dan buka ulang aplikasi. Contoh ini menunjukkan cara memperluas pola lama, tanpa mengharuskan fitur itu dibuat.

## 7. Daftar periksa sebelum menyerahkan perubahan

- [ ] Bandingkan tab baru dan chat aktif pada 1360 × 860 serta 1914 × 1005. Pastikan sapaan, maskot dan kolom pesan satu sumbu.
- [ ] Uji 660 × 525, panel kanan terbuka, sidebar terlipat, 10 tab, nama proyek panjang, dan font 22 px. Periksa juga 390 × 844 bila versi browser disentuh.
- [ ] Uji Gelap, Terang, Ikut sistem, satu aksen selain Lavender, mode Rapat, ilustrasi mati dan gerak berkurang. Periksa kontras label serta fokus.
- [ ] Buat dua draf, ganti model di salah satu tab, lalu berpindah tab. Draf dan model masing-masing harus tetap benar. Ubah model bawaan dan periksa tab baru.
- [ ] Coba pencarian, `/`, Enter, Shift+Enter, Esc, kirim ganda, hentikan respons, dan respons gagal. Periksa kontrol dengan keyboard.
- [ ] Buka Pengaturan dari kiri bawah. Pastikan 12 halaman masih bisa dijangkau. Uji daftar izin yang bertentangan dan konfirmasi bahwa kolom uji tidak menjalankan perintah.
- [ ] Jalankan `npm test` dan `npm run build`. Untuk perubahan Rust atau jembatan Tauri, jalankan `cargo test --locked --manifest-path src-tauri/Cargo.toml` dan `npm run tauri build -- --debug --no-bundle`.
- [ ] Jika tersedia, buka jendela asli melalui `npm run tauri dev` di Linux. Laporkan secara terpisah hasil uji browser, build native, dan pemeriksaan visual WebKitGTK. Sebutkan pengujian yang belum dijalankan.

### Instruksi singkat untuk agen berikutnya

Salin paragraf berikut ke instruksi proyek, misalnya ke bagian antarmuka dalam `AGENTS.md`, atau kirim bersama tugas ke agen.

> Baca DESIGN.md sebelum mengedit UI Pi Desktop. Identifikasi komponen dan variabel yang akan digunakan ulang. Kerjakan fitur yang diminta sambil menjaga tata letak tab baru dan chat aktif, akses Pengaturan di kiri bawah, serta lingkup preferensi. Pertahankan integrasi Rust yang sudah ada. Setelah perubahan, periksa dua tema dan jendela sempit. Laporkan berkas yang berubah, hasil uji, serta perbedaan yang disengaja dari panduan ini.

## 8. Penyesuaian saat fitur asli dipasang

Bagian ini mencatat perbedaan yang disengaja dari prototipe. Bila bertentangan dengan bagian sebelumnya, bagian ini yang berlaku.

- **Berkas.** `src/ui.css` dipertahankan apa adanya, sedangkan tambahan gaya ada di `src/extra.css`. `PiDesktop.jsx` dan `controller.js` digantikan `App.tsx`, `Thread.tsx`, `Panel.tsx`, `Prefs.tsx`, `Connect.tsx`, `Menus.tsx`, dan `Overlays.tsx`. Keadaan aplikasi ada di `src/store.ts`. ID, kelas, dan nama `data-do` tetap dipakai.
- **Tidak ada lagi simulasi.** Semua data berasal dari pi, Git, dan berkas di komputer. Penanda "simulasi" dihapus.
- **Tombol kirim** berubah menjadi Hentikan selama Pi bekerja. Enter tetap mengirim arahan tambahan, yang tampil sebagai antrean di atas kolom pesan.
- **Proses kerja Pi** (`Steps` di Thread.tsx) dilipat jadi satu baris di mode sederhana, yang bawaan. Izin, penolakan, dan perubahan file tidak pernah dilipat. Mode lengkap ada di Tampilan.
- **Peringatan sertifikat** (`.certificate`, Browser.tsx) menggantikan halaman yang ditahan `browser/certificates.rs`. Di jaringan lokal tombol utamanya "Tetap buka"; untuk situs internet, atau sertifikat yang berubah, segelnya merah dan tombolnya biasa. Situs yang dibuka dengan izin ditandai perisai kuning di bilah alamat.
- **Kartu tool** memakai `.codeCard`. Edit, tulis, dan terminal terbuka; tool baca terlipat. Tombol izin berada tepat di bawah kartu yang memintanya.
- **Tema terang memakai pemandangan siang** (`siang.webp`, `awan.webp`, `matahari.png`, `burung.png`), diwarnai ulang dari `senja.png` supaya bentuknya sama. Lapisannya: langit, matahari, awan, burung, daratan, lalu kelopak. Sapaannya ikut menjadi "Selamat siang". Mematikan Animasi menghentikan semuanya.
- **Lonceng di kanan atas** mengumpulkan pesan extension. Yang tetap muncul sebagai pemberitahuan: error, peringatan selagi bekerja, dan jawaban perintah extension yang diketik pengguna.
- **File dan folder** bisa dilepas di mana saja di jendela.
- **Lihat semua** membuka seluruh percakapan ke bawah di panel kiri, bukan dialog. Setiap baris punya tombol hapus.
- **Pemandangan dan pet bisa diganti** di Pengaturan → Tampilan (`scenes.tsx`, `pets.ts`). Pemandangan selain pegunungan digambar oleh `python3 art/pemandangan.py`; benda bergeraknya berada di `.world` dengan letak dalam persen gambar. Menambah pet cukup satu entri `PETS`: separuh kiri digambar dengan huruf, sisanya dicerminkan. Di halaman pilihan, hanya pet yang ditunjuk yang bergerak.
- **Kucing** berwarna oranye krem di tema terang dan ungu di tema gelap.
- **Layar terbagi**: dua percakapan berdampingan, masing-masing dengan kolom pesan dan status sendiri. Garis aksen di atas menandai sisi yang dipakai. Tab dan percakapan di panel kiri bisa ditarik ke sisi kiri atau kanan; sisi seberangnya tetap berisi tab yang aktif. Di bawah 700px hanya sisi itu yang tampil.
- **Nama di sapaan** diambil dari akun komputer dan bisa diganti di Umum.
- **Terminal** ada di bawah ruang kerja (`#terminal`), bukan di panel kanan: shell asli milik pengguna, digambar xterm.js. Tingginya bisa digeser, terminalnya bisa lebih dari satu, dan tidak terikat pada tab percakapan. Selama fokus di sana, semua tombol kecuali Ctrl+` dan Ctrl+Tab milik shell. Daftar izin hanya berlaku untuk Pi, tidak untuk ketikan pengguna di terminal.
- **Browser** (`#browser`) ada di kanan percakapan: satu panel dengan baris tab di atas bilah alamat. Tab situs, PDF, HTML, dan media digambar WebView terpisah (WebKit di Linux, WebView2 di Windows) yang ditaruh Rust di atas `#browserView`, jadi selalu berada di atas HTML: panel menyembunyikannya saat menu, dialog, atau tarikan perlu tampil di tempat yang sama. Tab file lain digambar `Preview.tsx`. Pi memakai panel ini lewat tool `browser`, di tabnya sendiri; izinnya per situs dan kartunya menyebut elemen yang dituju. Selama Pi bekerja, bilah alamat berwarna aksen.
- **Editor** (`src/Editor.tsx`, CodeMirror 6) adalah isi tab file teks di panel yang sama, dengan daftar file (`#tree`) di kirinya. Satu file punya satu editor walau tabnya berganti. Menyimpan (`file_save`) ditolak bila isi di komputer bukan lagi yang terakhir dilihat; penggunalah yang memilih versinya. Perubahan dari luar pada file tanpa editan langsung masuk dan ditandai. Editan yang belum disimpan dicadangkan di `localStorage` (`src/drafts.ts`) dan dibuka lagi saat aplikasi dijalankan. File di atas 1 MiB atau bukan UTF-8 hanya bisa dilihat. Jangan memakai kelas `.editor`; itu milik kotak pesan.
- **Kode yang dipilih** di editor memunculkan **Tanya Pi** (menjadi lampiran pesan) dan **Perbaiki ini** (disimpan dulu, lalu langsung dikirim bila kotak pesan kosong).
- **Ambil alih browser**: selagi Pi memakai browser ada tombol di baris alamat; bilah penuh hanya muncul saat pengguna yang memegangnya, supaya ukuran halaman tidak berubah-ubah. Selama itu Pi menunggu. Tindakan yang diminta sebelum pengambilalihan tidak pernah dijalankan sesudahnya; Pi menerima isi halaman terbaru. Pi juga bisa menyerahkan sendiri lewat aksi `handoff`, misalnya untuk login.
- **Kelancaran**: hanya giliran terbaru yang digambar (`RECENT` di Thread.tsx), giliran yang selesai tidak digambar ulang, dan Markdown yang mengalir diproses per potongan. Tanpa GPU, efek kabur di belakang jendela dilepas (`.cpu`). Jangan mematikan OpenGL untuk tampilan aplikasi: roda mouse ikut mati (`tests/wheel.mjs`).
- **Instruksi** disimpan dengan tombol Simpan, bukan otomatis, karena langsung mengubah `AGENTS.md` milik pengguna.
- **Bahasa.** Teks sumber berbahasa Indonesia di kode; terjemahannya di `src/en.txt`, satu baris `Indonesia|English`.
- **Tes.** `npm run test:e2e` menjalankan aplikasi asli dengan pi asli dan model tiruan.
