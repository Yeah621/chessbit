# Jembatan engine lokal (Windows)

Jembatan ini menjalankan engine `.exe` milikmu (Stockfish 19, Reckless, engine buatan sendiri — apa pun yang bicara UCI) dan menghubungkannya ke aplikasi lewat WebSocket **di komputermu sendiri**. Aplikasi tetap bisa dibuka dari Vercel; hanya engine-nya yang jalan di PC.

## Pasang (sekali)

1. Pastikan Node.js terpasang, lalu di folder proyek jalankan `npm install` (memasang pustaka `ws`).
2. Salin `bridge/engines.example.json` menjadi `bridge/engines.json`, lalu isi:
   - `path` — lokasi `.exe` tiap engine. Di JSON pakai garis miring biasa (`C:/engines/sf19.exe`) atau garis miring ganda (`C:\\engines\\sf19.exe`).
   - `options` (opsional) — opsi UCI yang dikirim otomatis, mis. `"Threads": 8, "Hash": 1024`. Tiap engine yang dibuka aplikasi memakai Hash ini sendiri-sendiri (live engine, garis what-if, dan review masing-masing satu proses), jadi jangan terlalu besar.
   - `allowedOrigins` — alamat aplikasimu: `http://localhost:3000` dan alamat Vercel-mu (mis. `https://nama-app.vercel.app`). Alamat selain yang tertulis di sini ditolak.
3. Jalankan: `npm run bridge` (atau `node bridge/bridge.mjs`). Ia memeriksa tiap engine dan mencetak ✓ atau ✗ beserta alasannya.

## Pakai

Biarkan jendela jembatan terbuka. Di aplikasi: menu pengaturan → **Engine lokal (.exe)** → **Cek koneksi**, lalu pilih engine untuk **Analisis** dan/atau **Lawan di Main**. Kalau jembatan mati atau engine gagal, aplikasi otomatis memakai Stockfish bawaan (WASM).

- Review yang sudah selesai tidak diulang otomatis; jalankan ulang untuk memakai engine baru. Review dari engine berbeda disimpan terpisah.
- Engine tanpa opsi `UCI_Elo` hanya menawarkan level **Maksimum** di Main. Engine tanpa `MultiPV` tetap bisa dipakai, tetapi Latihan hanya menerima langkah terbaiknya.
- Label langkah dan akurasi dikalibrasi untuk skala nilai Stockfish; engine lain bisa menilai sedikit berbeda.

## Keamanan

- Jembatan hanya mendengarkan `127.0.0.1` (bukan jaringan), menolak sambungan yang bukan dari `allowedOrigins` atau dengan Host selain localhost, dan membatasi jumlah engine yang berjalan.
- Halaman web hanya mengirim **id** engine, tidak pernah path. Yang bisa dijalankan hanya yang kamu tulis di `engines.json`.
- Perintah yang boleh lewat dibatasi ke perintah UCI biasa (`uci`, `isready`, `position`, `go`, `stop`, `setoption`, …). Opsi yang menunjuk file atau folder (EvalFile, SyzygyPath, log, …) tidak bisa diatur dari halaman — isi lewat `options` di `engines.json`.
- Jangan membuka port ini ke jaringan atau internet.

## Catatan

- **Izin Chrome (pertama kali):** untuk situs publik seperti Vercel, Chrome menampilkan jendela izin untuk menyambung ke perangkat lokal / `127.0.0.1`. Tekan **Cek koneksi** di pengaturan engine lokal lalu pilih **Izinkan**. Kalau jendelanya tertutup atau ditolak, aplikasi diam-diam memakai Stockfish bawaan; izin bisa diubah lewat ikon gembok di address bar → Setelan situs. Di `http://localhost:3000` jendela ini tidak muncul.
- Hanya file `.exe` (atau program lain yang bisa dijalankan langsung). File `.bat`/`.cmd` tidak didukung.
- Safari memblokir halaman HTTPS yang menyambung ke localhost; pakai Chrome, Edge, atau Firefox di desktop.
- Port bawaan 8765; ubah lewat `"port"` di `engines.json` dan di "Alamat jembatan" pada pengaturan aplikasi.
