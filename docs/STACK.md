# Keputusan teknologi Raksa

**Disetujui untuk MVP · Fondasi lokal tersedia.** Tim empat orang memakai satu repo TypeScript. Fondasi frontend dan Convex mengikuti pengalaman Curvis. Waktu integrasi diprioritaskan untuk membuktikan bahwa Reza dapat memilih alat, menunggu manusia, lalu mengubah rencana saat bukti berubah.

## Pilihan dan batas tanggung jawab

| Area | Pilihan | Penggunaan di Raksa |
| --- | --- | --- |
| Bahasa dan paket | TypeScript strict, Bun, satu `bun.lock` | Instalasi, skrip, kontrak bersama. Gunakan runtime Convex untuk backend dan Node.js untuk action yang memerlukan pustaka Node |
| Aplikasi web | React 19, Vite, React Router | Satu SPA untuk pemilik, dealer dan pembeli. Pisahkan rute serta proyeksi data per peran |
| UI | Tailwind CSS 4, shadcn/ui dengan Radix UI, Lucide React, Motion | Komponen aksesibel yang disesuaikan dengan [identitas Raksa](UX.md). Animasi opsional |
| Backend | Convex Cloud, Convex Database, Convex File Storage | Query reaktif, mutation transaksional, action untuk I/O, penyimpanan privat berkas sumber dan PO |
| Model | GLM 5.3 Flash melalui Arilo | Interpretasi bahasa dealer, pemilihan alat, pertanyaan dan usulan. P0 hanya mengirim teks |
| Kontrak | Zod dan validator Convex `v` | Zod untuk keluaran model, formulir dan normalisasi. Validator Convex untuk argumen, hasil fungsi dan dokumen. Aturan transaksi tetap di server |
| Orkestrasi | `@convex-dev/workflow` | Satu workflow per kasus aktif, langkah persisten, jeda untuk keputusan, lanjut lewat event, retry selektif |
| Dokumen | ExcelJS, PDF.js (`pdfjs-dist`), pdf-lib | XLSX tabular, PDF berteks per halaman, ekspor PO dari snapshot. PDF pindai memerlukan koreksi manual |
| Pengujian | Vitest, convex-test, Playwright | Fungsi murni, integrasi fungsi Convex dan alur multi-peran di browser |
| Rilis | Vercel dan Convex Cloud | Vercel menyajikan frontend Vite. Convex menjalankan backend, workflow dan penyimpanan |

React 19 dan Tailwind CSS 4 adalah target versi mayor. Catat versi Bun, Node.js, CLI Convex, SDK, komponen workflow dan dependensi lain yang benar-benar lolos uji dalam manifest, lockfile, serta [README](../README.md) saat bootstrap. Versi instalasi awal ada di [manifest](../package.json) dan [lockfile](../bun.lock). Paket `@google/genai` tercatat dalam instalasi awal dan tidak digunakan untuk target integrasi Reza. Integrasi agen, parser dan ekspor masih direncanakan. Belum ada hasil ukur latensi, biaya, atau akurasi model untuk chat toko.

## Alasan memilih arsitektur ini

- Antrean pesanan dan aktivitas Reza memakai langganan query Convex. Formulir dealer bisa membangunkan pekerjaan ketika tab pemilik tertutup. Tim tidak perlu mengelola server WebSocket atau antrean terpisah.
- Penyimpanan status, versi, audit, serta pemeriksaan bentrok berada di satu layanan. Konsekuensinya, tim harus mendesain indeks dan pemeriksaan keunikan di mutation. Jika pelaporan lintas toko kelak memerlukan banyak join, evaluasi kembali kebutuhan data relasional setelah MVP.
- Adapter Arilo membatasi deklarasi fungsi yang boleh dilihat model. Satu lapisan orkestrasi cukup. Tunda LangGraph, ADK, multi-agent dan orkestrator tambahan.
- Utamakan indeks SKU, dealer, periode dan full-text search untuk chat atau judul. Tambahkan pencarian vektor hanya jika evaluasi menunjukkan pencarian tersebut sering gagal. Tetap verifikasi SKU persis sebelum membeli.

## Tata letak yang dituju

Direktori berikut adalah rencana bootstrap. Direktori ilustrasi yang ada tetap terpisah.

```text
src/
  components/{ui,reza,layout}/
  features/{orders,evidence,recovery,approvals}/
  pages/{owner,dealer,customer}/
convex/
  convex.config.ts              registrasi komponen Workflow
  schema.ts                     tabel dan indeks
  orders.ts, offers.ts, approvals.ts, purchaseOrders.ts
  requests.ts, recoveries.ts    gerbang manusia dan status kasus
  agent/                        adapter Arilo, instruksi, keputusan, tools/
  workflows/recoverOrder.ts     urutan langkah dan event
  ingestion/                    Excel, PDF, chat
  exports/                      pembuatan PO
shared/
  domain/                       margin, kelayakan, kendala murni
  schemas/                      skema Zod dan tipe DTO
tests/{unit,integration,e2e}/
evals/{fixtures,templates,baselines}/
evals/runner.ts
```

Jaga `shared/` bebas kunci, SDK server dan akses jaringan. Jangan masukkan fixture lengkap atau jawaban evaluasi ke bundel Vite. Gunakan modul `"use node"` khusus action bila diperlukan untuk SDK atau parser. Pisahkan modul itu dari query, mutation, dan definisi workflow. Uji parsing lokal dan di Convex Cloud dengan dua berkas kecil sebelum menerima file lebih besar.

## Konfigurasi dan rilis

| Nama | Diatur di | Makna |
| --- | --- | --- |
| `VITE_CONVEX_URL` | Vite lokal dan build Vercel | URL deployment Convex untuk klien, bersifat publik |
| `CONVEX_DEPLOYMENT` | Mesin pengembang via CLI | Identitas deployment dev, pisahkan dari produksi |
| `ARILO_API_KEY` | Environment backend Convex | Kunci Arilo khusus `internalAction`. Jangan catat nilainya |
| `ARILO_MODEL` | Environment backend Convex | ID aktual GLM 5.3 Flash yang telah diverifikasi di Arilo. Jangan menebak ID atau memberi nilai bawaan. Simpan ID aktual di metadata setiap run |
| `APP_ORIGIN` | Environment backend Convex | Origin frontend tepercaya untuk tautan dealer dan pembeli |
| `CONVEX_DEPLOY_KEY` | Rahasia CI bila memakai deployment otomatis | Batasi pada job deploy dan lingkungan yang sesuai |

Konfigurasi Arilo adalah target integrasi. Validasi kedua variabel di server sebelum memanggil model. Jika konfigurasi kosong atau ID tidak sesuai, hentikan langkah dengan kesalahan konfigurasi. Batasi satu panggilan aktif per akun Arilo lintas kasus dan percobaan ulang. Jangan beralih ke model atau penyedia lain. Jangan menaruh kunci rahasia dalam variabel berawalan `VITE_`. Siapkan contoh konfigurasi hanya dengan nama dan nilai contoh aman.

1. Pasang dependensi dengan Bun dan aktifkan komponen Workflow. Konfigurasikan deployment dev, uji autentikasi pemilik, formulir terbatas, akses model dan kuota. Penyedia identitas pemilik masih perlu dipilih. Identitas dan toko wajib diverifikasi server.
2. Terapkan skema, indeks, fungsi dan komponen Convex dari commit yang sama dengan build frontend. Pastikan deployment pratinjau tidak menulis data produksi. Isi ruang demo dengan data sintetis terisolasi.
3. Arahkan Vercel ke build Vite dan atur fallback rute SPA agar tautan langsung berfungsi saat refresh. Uji dari sesi bersih dan perangkat kedua. Cek integrasi sesuai [daftar hari pertama](DELIVERY.md).
4. Simpan SHA, versi, hasil tes dan cara pemulihan saat rilis. Periksa kuota dan harga model sebelum demo. Ukur pemakaian termasuk percobaan ulang dan biaya per kasus pada [evaluasi](EVALUATION.md). Jika ID atau kuota bermasalah, laporkan dan uji ulang perubahan sebelum membekukan versi.

## Rujukan implementasi

- [Kontrak alat Reza](REZA.md) dan [uji integrasi Arilo](DELIVERY.md)
- [Convex Workflow dan event](https://github.com/convex/workflow), [actions](https://docs.convex.dev/functions/actions) dan [scheduled functions](https://docs.convex.dev/scheduling/scheduled-functions)
- [Transaksi Convex](https://docs.convex.dev/database/advanced/occ), [indeks](https://docs.convex.dev/database/reading-data/indexes) dan [deployment Vercel](https://docs.convex.dev/production/hosting/vercel)
