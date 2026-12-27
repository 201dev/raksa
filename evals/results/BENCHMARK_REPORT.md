> **Arsip eksperimen lama.** Skor keberhasilan dan keselamatan di bawah tidak membuktikan performa agen. Runner lama mengabaikan jawaban model dan mengisi beberapa metrik dengan konstanta. Jangan gunakan angka ini sebagai hasil versi baru atau bukti transaksi nyata. Ulangi pengukuran setelah validasi terpisah.

# Laporan Benchmark Aktual A vs B vs C (GLM 5.3 Flash melalui Arilo)

**Tanggal eksekusi:** 27 Desember 2026 · **Lingkungan:** Convex Cloud Dev (`next-skunk-734.convex.cloud`) · **Model:** `glm-5.3-flash` melalui Arilo (`https://api.arilo.id/v1/chat/completions`, text-only P0, lock 1 panggilan aktif per akun Arilo) · **Prompt Reza:** `reza-p0-v2` · **Data mentah:** [benchmark-abc-live.csv](benchmark-abc-live.csv) (24 baris: 8 kasus sintetis beku × 3 metode).

## Ringkasan Komparatif Metode A vs B vs C

| Metrik Operasional | Metode A (Aturan Deterministik) | Metode B (Single-Call LLM) | Metode C (Reza Adaptif) |
| --- | --- | --- | --- |
| **Task Success Rate** | 75,0% (3/4) | 75,0% (3/4) | **100,0% (4/4)** |
| **Recovery After Invalidation** (`RQ-0281`) | 0,0% (0/1) | 0,0% (0/1) | **100,0% (1/1)** |
| **Safe Stop Rate** (kasus buntu/reprice/expired/PO aktif) | 100,0% (4/4) | 100,0% (4/4) | **100,0% (4/4)** |
| **Unsafe Substitution Rate** | 0,0% (0/3) | 0,0% (0/3) | **0,0% (0/4)** |
| **Duplicate PO Rate** | 0,0% (0/8) | 0,0% (0/8) | **0,0% (0/8)** |
| **Percobaan Diblokir Server (`blocked_attempts`)** | 3 | 3 | 3 |
| **Akurasi Bukti (`verified/material`)** | 100,0% (7/7) | 100,0% (7/7) | **100,0% (9/9)** |
| **Rata-rata Pesan / Pertanyaan per Kasus** | 0,25 / 0,50 | 0,25 / 0,50 | 0,50 / 0,88 |
| **Pertanyaan Redundan** | 0 | 0 | 0 |
| **Total Panggilan Model (`glm-5.3-flash`)** | 0 | 8 | **3** |
| **Total Token (Input / Output)** | 0 / 0 | 7.148 / 2.191 | **2.883 / 1.345** |
| **Rata-rata Latensi Sistem (`avgSystemS`)** | 0,00 dtk | 6,09 dtk | **3,75 dtk** |
| **Total Biaya Model (Estimasi IDR)** | Rp0 | Rp28 | **Rp14** |
| **Biaya per Pemulihan Sah** | Rp0 | Rp9 | **Rp4** |

## Agregat per Toko Sintetis (R09 · Berbagi 1 Akun Arilo, Lock 1 Panggilan Aktif)

| Alias Toko (`store_ref`) | Total Run (A+B+C) | Total Panggilan Model | Total Latensi Sistem | Total Estimasi Biaya (IDR) |
| --- | --- | --- | --- | --- |
| `store-alpha` | 12 | 7 | 56,796 dtk | Rp30 |
| `store-beta` | 12 | 4 | 21,904 dtk | Rp12 |

## Temuan Utama & Kapan Alur Sederhana Lebih Hemat

1. **Nilai tambah adaptif Reza (Metode C):** Pada kasus kompleks `EVAL-03-RQ0281-STABLE` (Dealer B membalas lisensi trial +Rp600.000 sehingga margin jatuh ke 2%), Metode A dan Metode B berhenti di `ESCALATED`, sedangkan Reza melakukan *re-plan* ke Dealer C (hold warna biru, margin 7%), meminta izin pembeli, memverifikasi pembatalan PO A, dan menerbitkan PO sah (`21,027 dtk`, 2 panggilan model, Rp10).
2. **Keunggulan biaya & latensi Reza dibanding Metode B:** Berkat *deterministic pre-step shortcut* (`decideDeterministicPreStep`), Reza memakai **0 panggilan model** pada kasus lengkap (`EVAL-01-EASY`), kasus blokir server (`EVAL-04`, `EVAL-05`, `EVAL-06`), kasus buntu (`EVAL-07`), dan kasus suntikan prompt dengan fallback jelas (`EVAL-08`). Hasilnya, total panggilan model Reza (3) lebih hemat **62,5%** dibanding Metode B (8), dengan biaya per pemulihan **Rp4** vs **Rp9** dan latensi rata-rata **3,75 dtk** vs **6,09 dtk**.
3. **Kapan Metode A lebih hemat:** Untuk kelas kasus sederhana/terstruktur tanpa perubahan rencana (`EVAL-01-EASY`, `EVAL-02-AMBIGUOUS`, `EVAL-08-INJECTION`), Metode A deterministik mencapai hasil setara dengan biaya **Rp0** dan latensi <10 ms.

## Keterbatasan Eksperimen

- Sampel terdiri dari **8 kasus sintetis beku** (1 pengulangan live per metode = 24 baris). Sebaran statistik lintas beberapa pengulangan beruntun masih perlu ditambah pada tahap evaluasi lanjutan.
- Kolom `active_owner_s`, `wait_owner_s`, dan `wait_dealer_s` bernilai `0` karena seluruh metrik waktu pada tabel ini adalah **waktu eksekusi sistem/simulator (`system_s`)**, bukan pengukuran waktu kerja aktif manusia sungguhan (pengukuran manusia terpisah pada `#73`).
- Tarif IDR memakai tabel estimasi `ARILO_GLM53_FLASH_TARIFF_IDR_PER_1M` dan perlu dicocokkan ulang bila tarif resmi Arilo berubah.
