# Raksa

Raksa dirancang sebagai **Vertical SaaS untuk pengadaan toko komputer independen**. Setiap toko bekerja di ruang privat dengan dealer, bukti, dan kebijakannya sendiri. Reza membantu pemilik memeriksa penawaran, menjaga margin, dan mencari pengganti saat pasokan berubah. Pemilik memutuskan pembelian. Pembeli menyetujui perubahan janji.

**Investigate → Prevent → Recover** adalah pembeda yang diuji di MVP. Reza menelusuri bukti dealer, menandai risiko biaya dan stok sebelum DP, lalu mencari pengganti yang menjaga kesepakatan jika pasokan berubah setelah DP.

**Status prototipe lokal** — UI contoh memakai data sintetis di memori. Backend Convex menyediakan sesi demo, pesanan, pencatatan DP, impor XLSX, investigasi Reza, persetujuan, penerbitan PO internal dan ekspor PDF. Tes integrasi menjalankan Convex Workflow lokal dengan respons Arilo tiruan. Integrasi layar, verifikasi pada deployment dev dan uji model nyata tetap perlu diperiksa sebelum rilis.

## Mulai cepat

Diuji dengan Bun 1.4.5 dan Node.js 26.15.1. Jalankan dari akar repo.

```sh
bun install --frozen-lockfile
bun run dev
```

Buka alamat Vite di terminal. Halaman contoh bekerja tanpa akun dan tanpa API key. Geser Total HPP pesanan #0281 melewati Rp9.400.000 untuk melihat peringatan margin, lalu tekan Reset. Data sintetis hanya ada di memori halaman. Kalkulasi berjalan lokal menggunakan fungsi yang sama dengan backend.

## Backend lokal

Pada clone baru tanpa konfigurasi Convex, jalankan perintah berikut di terminal terpisah. CLI mengunduh backend lokal, menulis `.env.local`, menerapkan skema Raksa dan memasang Workflow. Mulai ulang Vite setelah variabel lingkungan berubah.

```sh
CONVEX_AGENT_MODE=anonymous bun run backend
```

Selama backend aktif, uji dari terminal lain. Hasil yang diharapkan adalah `balance` 8000000 dan `maxCost` 9400000.

```sh
bunx convex run budget:calculate '{"price":10000000,"deposit":2000000,"minimumBps":600}'
```

Untuk sesi berikutnya gunakan `bun run backend`. Periksa target deployment sebelum menjalankannya. Lihat [.env.example](.env.example) dan [konfigurasi target](docs/STACK.md). Sertakan `convex/_generated/` dan `bun.lock` di Git.

### Konfigurasi Reza saat integrasi

Pratinjau lokal dan tes otomatis standar tidak memerlukan kunci model. Untuk mengulang alur sintetis tanpa jaringan, jalankan `bunx vitest run tests/integration/demoSession.test.ts`. Tes mencakup dua toko, aktivasi tautan, reservasi dealer, persetujuan atau penolakan pembeli, perubahan harga dan penerbitan satu PO.

Untuk login demo, atur `RAKSA_DEMO_ALPHA_KEY` dan `RAKSA_DEMO_BETA_KEY` secara terpisah di environment backend Convex. Gunakan nilai acak yang berbeda dengan panjang minimal 32 karakter. Atur `APP_ORIGIN` sesuai alamat aplikasi sebelum membuat tautan. Lihat [kontrak integrasi](docs/ARCHITECTURE.md#kontrak-integrasi-demo).

Atur `ARILO_API_KEY` dan `ARILO_MODEL` hanya di environment backend Convex. Verifikasi ID aktual GLM 5.3 Flash di Arilo sebelum mengisi `ARILO_MODEL`. Jangan gunakan awalan `VITE_` atau mencetak kunci ke log.

## Pengujian

```sh
bun run check
bunx playwright install chromium
bun run e2e
bun run preview
```

`bun run check` menjalankan seluruh tes Vitest (termasuk convex-test), pemeriksaan TypeScript dan build Vite. Gunakan `bun run test:docs` untuk memeriksa tautan, contoh JSON, pemetaan kebutuhan, [fixture](evals/fixtures/RQ-0281.json) dan [templat CSV](evals/templates/results.csv) saja.

Playwright memulai Vite sendiri di port 4173. Jika memakai Chromium lokal, isi `CHROMIUM_PATH` dengan lokasi executable sebagai pengganti langkah instalasi browser. Jalankan preview setelah build selesai.

## Stack MVP

- **Web** — TypeScript, Bun, React 19, Vite, React Router, Tailwind CSS 4, shadcn/ui, Radix UI, Motion dan Lucide React.
- **Backend** — Convex Cloud, Convex Database dan File Storage. Frontend di Vercel.
- **Reza** — GLM 5.3 Flash melalui Arilo. P0 hanya mengirim teks dengan maksimal satu panggilan aktif per akun Arilo, tanpa beralih model atau penyedia. Zod memvalidasi keputusan. Satu workflow Convex menyimpan langkah dan menunggu respons manusia.
- **Dokumen dan pengujian** — ExcelJS, pdf-lib (ekspor PO), PDF.js (impor P1), Vitest, convex-test dan Playwright.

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
| Menguji alur dan membandingkan tiga metode | [Evaluasi](docs/EVALUATION.md) dan [kasus RQ-0281](evals/fixtures/RQ-0281.json) |
| Membagi pekerjaan empat anggota dan menyiapkan demo | [Rencana pengerjaan](docs/DELIVERY.md) |

## Contoh penggunaan yang dituju

> Dealer A kehabisan stok. Pertahankan harga Rp10 juta, RAM minimal 16 GB, Office permanen, garansi resmi dan margin minimal 6%. Unit harus bisa diambil sebelum Jumat. DP sudah masuk.

Reza menemukan dua catatan berbeda tentang Office. Pemilik menyetujui permintaan klarifikasi. Dealer menyatakan lisensi hanya trial. Reza menghitung ulang lewat alat, mengusulkan alternatif, dan menampilkan bukti untuk setiap perubahan. Pembeli memutuskan perubahan warna. Pemilik melihat biaya terakhir dan mengizinkan PO. Jika biaya berubah sebelum eksekusi, Raksa menahan PO. Pemilik perlu meninjau ulang penawaran.

## Rilis dan pengakuan

Konfigurasi Vercel memuat fallback SPA. Periksa kesiapan deployment, konfigurasi demo dan hasil uji pengguna sebelum publikasi. Tim belum memilih lisensi distribusi. Codex membantu menyusun dokumentasi, ilustrasi dan kode awal. Catat kontribusi tim dan lisensi dependensi sebelum publikasi.
