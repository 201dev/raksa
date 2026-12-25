# Raksa

Raksa membantu pemilik toko komputer menjaga janji kepada pembeli saat stok, harga, atau syarat dealer berubah. Reza, agen pengadaan Raksa, menelusuri bukti, meminta klarifikasi, dan menyusun rencana pengganti. Pemilik tetap memegang keputusan pembelian.

**Status saat ini — rancangan pra-implementasi.** Repositori berisi spesifikasi, contoh sintetis, dan pemeriksa dokumentasi. Aplikasi, integrasi model, deployment, kredensial demo, serta hasil uji pengguna belum tersedia.

## Stack MVP

- **Web** — TypeScript, Bun, React 19, Vite, React Router, Tailwind CSS 4, shadcn/ui, Radix UI, Motion dan Lucide React.
- **Backend** — Convex Cloud, Convex Database dan File Storage. Frontend di Vercel.
- **Reza** — Gemini 3.8 Flash melalui Google Gen AI SDK. Zod memvalidasi keputusan. Convex Workflow menyimpan langkah dan menunggu respons manusia.
- **Dokumen dan pengujian** — ExcelJS, PDF.js, pdf-lib, Vitest, convex-test dan Playwright.

## Mulai dari sini

| Jika kamu ingin… | Baca |
| --- | --- |
| Memutuskan masalah, cakupan, dan kriteria penerimaan | [PRD.md](PRD.md) |
| Memberi tugas kepada coding agent | [AGENTS.md](AGENTS.md) |
| Menentukan kelayakan penawaran, revisi, dan otorisasi | [Aturan domain](docs/DOMAIN.md) |
| Menyiapkan dependensi, struktur folder, environment dan deployment | [Keputusan teknologi](docs/STACK.md) |
| Membangun penyimpanan, API, dan pemrosesan peristiwa | [Arsitektur](docs/ARCHITECTURE.md) |
| Mengembangkan satu agen yang memilih alat dan melanjutkan pekerjaan | [Kontrak Reza](docs/REZA.md) |
| Mendesain layar pemilik, dealer, dan pembeli | [Panduan UI/UX](docs/UX.md) |
| Melihat pose dan ekspresi maskot | [Lembar karakter Reza](assets/reza/Reza-Character-Sheet.svg) |
| Menguji alur dan membandingkan tiga metode | [Evaluasi](docs/EVALUATION.md) dan [kasus RQ-0281](docs/examples/RQ-0281.json) |
| Membagi pekerjaan empat anggota dan menyiapkan demo | [Rencana pengerjaan](docs/DELIVERY.md) |

## Contoh penggunaan yang dituju

> Dealer A kehabisan stok. Pertahankan harga Rp10 juta, RAM minimal 16 GB, Office permanen, garansi resmi dan margin minimal 6%. Unit harus bisa diambil sebelum Jumat. DP sudah masuk.

Reza menemukan dua catatan berbeda tentang Office. Pemilik menyetujui permintaan klarifikasi. Dealer menyatakan lisensi hanya trial. Reza menghitung ulang lewat alat, mengusulkan alternatif, dan menampilkan bukti untuk setiap perubahan. Pembeli memutuskan perubahan warna. Pemilik melihat biaya terakhir dan mengizinkan PO. Jika biaya berubah sebelum eksekusi, Raksa menahan PO dan membuka kembali investigasi.

## Menjalankan pemeriksaan yang tersedia

Dari akar repo dengan Python 3.10+ dan pustaka standar, jalankan perintah berikut.

```sh
python3 docs/check.py
```

Pemeriksaan mencakup rujukan dokumen lokal, pemetaan kebutuhan ke skenario uji, contoh JSON, dan konsistensi angka kasus sintetis. Pengujian aplikasi dan evaluasi model masih perlu dibangun.

## Status pengembangan

- **Prasyarat aplikasi** — Bun, Node.js yang kompatibel dengan toolchain, akses Convex Cloud, Gemini API dan Vercel. Versi persis dan perintah aplikasi akan dicatat setelah bootstrap.
- **Konfigurasi** — pemeriksa dokumen tidak memakai variabel lingkungan. Lihat [konfigurasi target](docs/STACK.md). Saat bootstrap, dokumentasikan penerapan skema, seed, dev, build dan tes berdasarkan skrip yang sudah dijalankan.
- **Akses demo** — rencananya satu ruang data sintetis terisolasi per sesi. Isi URL dan cara masuk yang telah diverifikasi sebelum penyerahan.
- **Lisensi dan pengakuan** — tim belum memilih lisensi distribusi. Dokumentasi awal dibantu Codex. Catat kontribusi tim, pemakaian AI, aset dan lisensi dependensi aktual sebelum publikasi.
