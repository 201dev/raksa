# Arsitektur Raksa di Convex

**Desain P0 untuk [stack yang dipilih](STACK.md).** Nama fungsi di sini adalah kontrak target. Query internal `budget:calculate` sudah diuji di Convex lokal. Deployment cloud belum tersedia. SPA React di Vercel memakai klien Convex. Logika bisnis berada di Convex Cloud. Alur transaksi mengikuti [DOMAIN](DOMAIN.md) dan keputusan adaptif mengikuti [REZA](REZA.md).

```mermaid
flowchart LR
    O[Pemilik] --> UI[React di Vercel]
    D[Dealer dan pembeli] --> F[Formulir terbatas]
    UI --> Q[Query reaktif]
    UI --> M[Mutation pemilik]
    F --> P[Action validasi tautan]
    P --> M2[Mutation respons]
    M --> DB[(Convex Database)]
    M2 --> DB
    DB --> Q
    Q --> UI
    M --> W[Convex Workflow]
    M2 -->|sendEvent| W
    W -->|runAction| A[Reza internal action]
    A --> G[GLM 5.3 Flash melalui Arilo]
    G -->|usulan fungsi| A
    W -->|runQuery| T[Pencarian dan evaluasi]
    T --> DB
    W -->|runMutation| TX[Validasi dan transaksi]
    TX --> DB
    M --> I[Action impor]
    TX --> E[Action ekspor]
    I --> FS[Convex File Storage]
    E --> FS
    I --> TX
```

## Batas eksekusi

- **Query** membaca data sesuai lingkup toko dan mengembalikan DTO minimum. UI berlangganan status tanpa membuka riwayat workflow mentah. Waktu kedaluwarsa memerlukan mutation terjadwal, karena berlalunya jam saja tidak memicu perubahan data.
- **Mutation** memvalidasi aktor, versi, aturan serta idempotensi dan menulis secara atomik. Gunakan `ctx.scheduler.runAt` untuk masa berlaku dan `runAfter` untuk tindakan latar yang perlu dijadwalkan bersama commit. Panggilan jaringan eksternal berjalan di action.
- **Action** menangani parsing dan PDF. Hanya `internalAction` yang boleh memanggil Arilo dengan masukan teks. Action membaca dan menulis lewat fungsi internal. Setiap panggilan balik ke mutation mengambil keputusan berdasarkan data terkini. Simpan argumen dan hasil langkah sesingkat mungkin, tanpa token, file mentah atau percakapan lengkap.
- **Workflow** mengatur urutan langkah dan jeda, sementara dokumen bisnis menyimpan kebenaran tentang harga, izin dan PO. Kembalikan ID bukti antar-langkah dan ambil konten seperlunya. Satu kasus memiliki satu workflow aktif.

## Penyimpanan minimum

Gunakan ID opak dan waktu server. Semua relasi bisnis membawa lingkup toko, termasuk kueri latar dan referensi antartabel. Gunakan `v.id` untuk referensi dokumen. Cocokkan keanggotaan dan `store_id` saat dereferensi. Nomor seperti RQ-0281 adalah referensi tampilan, terpisah dari ID Convex.

| Entitas | Kolom penting dan batas |
| --- | --- |
| stores, users | Nama toko, zona waktu dan margin bawaan (defaultMinimumBps). Untuk P0, users.storeId mengikat pemilik ke satu toko. Ambil toko dari sesi server, termasuk saat mengubah pengaturan |
| Order, OrderRevision | id, active_revision, active_case_id, active_po_id, row_version, snapshot syarat, harga, currency, deadline_exclusive, minimum_bps, previous_revision. Unik per order dan nomor versi |
| Payment | order_id, reference unik per toko, amount, confirmed_by, evidence_id, confirmed_at. Hanya tambah |
| Source, Claim | dealer, jenis, storage_id atau teks, digest, waktu sumber dan impor, locator, sku_scope, field, value, valid_until, status, supersedes_id. Pertahankan asal |
| Offer, Hold | dealer, sku, kondisi, biaya terurai, ready_at, claim_ids, version, order_id, ref, quantity, expires_at, consumed_by. Unik per dealer dan ref hold |
| RecoveryCase, Run | order_id, base_revision, goal, state, reason, workflow_id, checkpoint, pending_request, wait_event_id, steps, budget. Satu kasus terbuka per order P0 |
| Plan, Decision | plan_id, version, offer_version, diff, claim_ids, hold_id, snapshot, actor, action, recipient, payload_digest, outcome, expires_at, consumed_at |
| Request, Response | role, subject, request_version, token_digest, expires_at, revoked_at, consumed_at, evidence_id. Satu balasan final per request |
| PurchaseOrder | order_id, revision_id, replaces_id, plan_id unik, status, snapshot, number unik, artifact_storage_id. Order menunjuk satu PO aktif |
| Event, Audit, Idempotency | event_id unik, case_id, sequence, jenis, actor, waktu, referensi bukti, hasil, payload_digest, result_id. Kunci unik per toko, aktor, operasi dan kunci permintaan |

### Indeks dan keunikan

**R12 · Sebelum DP.** Validasi masukan dan keluaran, baca toko dari sesi dan muat ulang penawaran, margin serta bukti pada jam server. Gunakan fungsi murni biaya, spesifikasi dan waktu bersama tanpa memanggil orders.create atau pemeriksa hold berbasis order. Bila fungsi anggaran membutuhkan deposit, nol hanya untuk perhitungan. Jangan tulis pembayaran. Query reaktif tidak memanggil model. Gunakan hasil interpretasi sumber yang sudah tersedia. Bukti ambigu menghasilkan saran pertanyaan untuk pemilik. Setelah kedaluwarsa, tandai hasil usang dan minta pemeriksaan ulang. Pembuatan v1 merupakan tindakan terpisah dengan validasi baru.

Definisikan indeks di `convex/schema.ts`. Untuk pencarian penawaran gunakan `by_store_sku` dan `by_store_dealer_time`. Untuk chat gunakan search index dengan filter toko dan dealer. Simpan timeline lewat `by_store_case_sequence`. Hindari membaca semua dokumen untuk setiap langkah.

Untuk keunikan, baca rentang indeks yang tepat dan tulis dalam mutation yang sama. Contohnya `by_store_payment_ref`, `by_store_dealer_hold_ref`, `by_store_order_revision`, `by_store_plan`, `by_store_po_number` serta `by_store_actor_operation_key`. Indeks mempercepat pencarian. Mutation harus menolak duplikasi secara eksplisit. Baca dan perbarui dokumen order bersama saat mengubah `active_case_id` atau `active_po_id` agar transaksi bersamaan berbenturan pada data yang sama. Lihat [optimistic concurrency control](https://docs.convex.dev/database/advanced/occ).

### Impor dan bukti

ExcelJS membaca tabel XLSX di action. P0 menerima chat dan catatan invoice manual. Tolak PDF saat impor hingga P1. Ekspor PO tetap PDF. Validasi tipe aktual, ukuran serta jumlah sheet/baris. Jangan menjalankan formula, makro atau tautan dari unggahan. Simpan sumber privat dengan sidik isi untuk deduplikasi dalam toko dan dealer yang sama. Pecah XLSX per sheet/baris/sel, chat per pesan, invoice per nomor dan baris. Tampilkan pratinjau beserta nilai belum pasti. Baris ambigu masuk antrean koreksi. Koreksi membuat klaim baru beratribusi. Versi sumber asli tetap dapat diperiksa.

## Kontrak fungsi Convex

Mutasi bisnis menerima `idempotency_key` yang stabil untuk satu maksud, termasuk saat retry. Perubahan berversi menyertakan `expected_version`. Dapatkan identitas pemilik melalui sesi yang diverifikasi server. `internalQuery`, `internalMutation` dan `internalAction` hanya dipanggil backend. Rute React untuk pembeli dan dealer membawa token terbatas, tanpa mengekspos fungsi internal.

| Fungsi target | Jenis | Kontrak |
| --- | --- | --- |
| `offers.preview` | query pemilik | Kebutuhan, harga target, margin, tenggat dan ID penawaran → batas HPP, status awal, alasan, lokasi bukti, waktu pemeriksaan dan hal yang perlu ditanyakan (R12) |
| `orders.create` | mutation | Janji, harga dan tenggat menghasilkan order serta v1 |
| `orders.confirmPayment` | mutation | Pemilik mengonfirmasi referensi, nominal dan bukti DP unik |
| `sources.createUploadUrl`, `sources.submit` | mutation | Otorisasi unggahan terbatas, kaitkan file atau chat dengan toko dan dealer, jadwalkan impor |
| `ingestion.parse` | internalAction | Ambil berkas privat, validasi, lalu simpan klaim melalui internal mutation |
| `recoveries.start` | mutation | Validasi tujuan dan order, buat kasus dan mulai workflow, kembalikan case_id |
| `recoveries.get`, `claims.get` | query | Versi, status, aktivitas, aksi yang diizinkan serta detail dan lokasi bukti pemilik |
| `approvals.reviseDraft` | mutation | Edit isi atau penerima, cabut izin terkait, bangunkan peninjauan ulang |
| `approvals.decide` | mutation | Simpan keputusan pemilik sesuai versi dan digest tindakan, beri sinyal ke workflow |
| `requests.activate` | action pemilik | Setelah izin pesan, buat token dan panggil mutation internal untuk mengaktifkan permintaan dengan digest token. Tampilkan tautan sekali |
| `requests.preview`, `requests.respond` | action terbatas | Hitung digest token dan panggil query pratinjau atau mutation respons internal. Hanya respons mengonsumsi permintaan |
| `purchaseOrders.verifyCancellation` | mutation | Pemilik memverifikasi bukti pembatalan untuk nomor PO yang tepat |
| `purchaseOrders.issue` | internalMutation | Validasi ulang rencana dan otorisasi, terbitkan PO tepat satu kali |
| `purchaseOrders.recordStatus` | mutation | Catat bukti pengiriman atau pengakuan manual tanpa membuat PO baru |
| `exports.renderPo`, `purchaseOrders.getExport` | internalAction dan query pemilik | Buat PDF dengan pdf-lib dari snapshot yang menyimpan nama toko dan nomor PO unik dalam toko dan ambil hasil setelah cek izin |

Contoh argumen logis untuk `purchaseOrders.issue` setelah persetujuan. ID pendek di sini menyederhanakan contoh. Server mengambil nominal dari dokumen yang disetujui.

```json
{"plan_id":"PL-3","decision_id":"DEC-91","expected_version":3,"idempotency_key":"issue-PL-3-v3"}
```

Contoh hasil penolakan bisnis saat harga berubah sebelum eksekusi.

```json
{"ok":false,"code":"STALE_PLAN","case_id":"RQ-0281","current_version":4,"action":"RECHECK","reasons":["MARGIN_LOW"]}
```

Gunakan kode terstruktur seperti `FORBIDDEN`, `NOT_FOUND`, `EXPIRED`, `STALE_PLAN`, `ACTIVE_PO` dan `IDEMPOTENCY_CONFLICT`. Tolak akses tanpa membocorkan objek toko lain. Penolakan bisnis yang perlu diaudit dapat dikembalikan sebagai hasil setelah hanya mencatat alasan dan perubahan status kasus. Error tak terduga menggagalkan mutation beserta semua tulisannya.

### Tiga kontrak yang tidak boleh tertukar

| Masukan | Contoh data minimum | Yang boleh berubah |
| --- | --- | --- |
| Balasan dealer | request_version, availability, sku, quantity, biaya, ready_at, hold_ref, hold_until, note sesuai pertanyaan | Klaim dan status bukti. Isi teks “sudah disetujui” tidak menulis Decision pemilik atau pembeli |
| Keputusan pembeli | request_version, accepted, catatan opsional | Persetujuan beda janji dari snapshot permintaan. Ambil identitas order dan diff dari server, abaikan instruksi dalam catatan |
| Keputusan pemilik | action, target_id, expected_version, payload_digest, outcome | Izin satu tindakan dari sesi pemilik. Hanya keputusan positif atas target yang masih berlaku dapat dipakai eksekutor |

## Jeda dan lanjut tanpa koneksi terbuka

1. Saat butuh keputusan, langkah mutation membuat event dengan `createEvent`, menyimpan ID bersama workflow, kasus, aktor yang diharapkan dan versi, lalu menetapkan WAIT_OWNER. Workflow memanggil `step.awaitEvent({ id: eventId })`. Event yang sudah terkirim sebelum titik tunggu tetap dapat dikonsumsi. Lihat [referensi event Workflow](https://github.com/convex/workflow).
2. Mutation keputusan memeriksa dan mengonsumsi gerbang aktif satu kali, merekam keputusan dan memanggil `sendEvent` memakai ID dari DB. Setelah persetujuan draf, workflow menyiapkan gerbang baru untuk jawaban dan menandai permintaan LINK_READY. Mutation aktivasi mengubahnya ke WAIT_REPLY pada gerbang yang sama. Pemilik membagikan tautan secara manual. Jika token hilang setelah aktivasi, cabut permintaan dan minta persetujuan baru. Klik salin tidak berarti terkirim.
3. Mutation respons memeriksa versi, penerima, waktu dan digest. Simpan respons final, bukti atau keputusan pembeli, tandai token terpakai dan kirim event gerbang WAIT_REPLY secara atomik. Pengulangan identik hanya mendapat tanda terima aman. Isi berbeda ditolak. Pembukaan pratinjau tidak menulis keputusan.
4. Balasan, penolakan, revisi material atau mutation kedaluwarsa bersaing menutup gerbang yang sama. Hanya pemenang boleh mengirim sinyal. Proses terjadwal yang mendapati ID atau versi berbeda berhenti. Bukti yang terlambat dapat ditinjau lewat jalur pemilik, tanpa menghidupkan izin lama.
5. Setelah bangun, lakukan **langkah query baru**. Periksa keadaan terbaru, keputusan, klaim, anggaran dan waktu. Hasil langkah sebelumnya yang diputar ulang tidak membuktikan harga atau izin masih berlaku. Jika model gagal, tangani sesuai [batas Reza](REZA.md). Kasus yang perlu bantuan dapat dilanjutkan manual dari checkpoint setelah memastikan tidak ada workflow aktif kedua.

## Penerbitan PO dalam satu mutation

1. Workflow memanggil `purchaseOrders.issue` hanya setelah keputusan positif pemilik atas PO. Periksa lingkup dan cari hasil menurut kunci. Kunci sama dengan isi berbeda selalu konflik. Untuk retry identik yang sah, kembalikan hasil sebelumnya.
2. Dalam mutation yang sama, baca order, revisi, plan, offer, hold, bukti pembatalan, PO aktif dan semua keputusan. Periksa [aturan domain](DOMAIN.md) dengan waktu server. Mutasi impor menandai kandidat terdampak sedang diproses dan menaikkan versi sebelum parsing. Tahan jika bukti material masih diproses. Terapkan aturan yang sama bila transaksi dijalankan ulang karena konflik.
3. Jika valid, buat revisi berikutnya dan PO, perbarui pointer order, konsumsi hold serta izin, simpan hasil idempoten, status ISSUED dan audit. Jadwalkan ekspor dalam mutation yang sama. Percobaan paralel dengan kunci berbeda tetap terhalang oleh pemeriksaan order, revisi dan PO aktif. Bila gagal, pertahankan revisi, DP dan komitmen semula.
4. Ekspor sesudah commit. Jika rendering gagal, ulangi pembuatan berkas dari snapshot yang sama. Jika hasil commit belum diketahui, baca status memakai kunci operasi dahulu. Perubahan bukti setelah PO terbit membuka kasus baru.

## Batas akses dan pemulihan

- Token acak berentropi tinggi, hanya digest disimpan. Ikat ke satu peran, tujuan, versi dan waktu. Tautan baru mencabut yang lama. Jangan simpan token di log, analitik, referer atau prompt. Terapkan HTTPS, no-store, pemeriksaan asal permintaan, proteksi CSRF sesuai sesi dan pembatasan laju. Tautan yang diteruskan dapat disalahgunakan. Untuk pilot, verifikasi identitas pembeli melalui kanal yang disepakati sebelum menerima revisi.
- Dealer hanya memperoleh SKU, kuantitas dan pertanyaannya. Pembeli hanya memperoleh janji lama, usulan, harga jual dan tenggat terkait. Pisahkan respons dari DTO pemilik di server. Jangan kirim kontak, HPP, dealer lain, atau catatan internal ke tampilan publik.
- Terapkan batas satu panggilan model aktif per akun Arilo di server, termasuk lintas workflow dan retry. Jangan mengandalkan batas per proses atau per kasus. Gunakan satu alur Convex Workflow tanpa antrean tambahan.
- Saat model gagal, hentikan inferensi tanpa mengganti model atau penyedia, simpan status dan izinkan peninjauan manual menggunakan validator yang sama. Tanpa DB, jangan konfirmasi keberhasilan. Log teknis memuat ID toko internal, ID korelasi, latensi, kode hasil, jumlah panggilan dan biaya. Batasi akses bukti mentah serta tetapkan masa simpan bersama toko sebelum pilot.

## Kontrak integrasi demo

- Panggil `stores.loginDemo({ alias, accessKey })` dengan alias `alpha` atau `beta`. Sesi berlaku delapan jam. Teruskan `sessionToken` ke fungsi pemilik, baca `stores.getPolicy` dan panggil `stores.logout` saat keluar. Toko yang baru dibuat memakai margin bawaan 600 atau 1000 bps. Gunakan data sintetis.
- Isi kondisi dan `minSsdGb` bila disyaratkan. Pesanan tanpa kondisi memakai `NEW`. Untuk `orders.confirmPayment`, sertakan referensi unik serta `evidenceId` atau `evidenceNote` hasil pemeriksaan pemilik. Raksa mencatat DP yang telah dikonfirmasi. Transfer uang berlangsung di luar aplikasi.
- Unggah XLSX lewat `sources.createUploadUrl` lalu serahkan `storageId` ke `sources.submit`. Server memeriksa ukuran, tipe, keterikatan toko dan digest dari penyimpanan. Tunggu impor dealer selesai sebelum pembaruan lain. Tinjau status `NEEDS_REVIEW` dan konfirmasi harga yang belum berlaku. Untuk input manual, sertakan `claimIds` pada setiap versi penawaran dan `sourceClaimId` pada `offers.recordHold`.
- Dari `recoveries.get`, pilih target aktif. Kirim ID, `expectedVersion`, `payloadDigest` dan kunci idempotensi ke `approvals.decide`. Izin pesan memakai `requestId` dan `APPROVE_MESSAGE`. Panggil `requests.activate` sekali lalu bagikan tautan secara manual. Izin PO memakai `planId` dan `APPROVE_PO` setelah persetujuan pembeli bila warna berubah.
- Untuk memperbarui penawaran, draf dealer harus menunjuk satu penawaran. Balasan harus menyebut SKU dan versi permintaan yang sesuai. Sertakan `priceExpiresAt` saat mengubah harga. Reservasi memerlukan nomor pesanan `holdOrderNumber`, `holdRef`, `holdUntil` dan `quantity` satu. Semua waktu API memakai milidetik Unix. Balasan identik tidak menggandakan efek.
- Sesudah pemilik memeriksa konfirmasi dealer yang merujuk nomor PO lama, sertakan `confirmedCancellationPoId` pada `sources.submitChat`. Gunakan bukti `po_cancellation` yang dihasilkan untuk `purchaseOrders.verifyCancellation`. Server memeriksa ulang bukti saat menerbitkan pengganti.
- Keputusan model `WAIT` atau `ASK_OWNER` ditahan untuk pemeriksaan pemilik. Bila koneksi model terputus tanpa respons, akun tetap terkunci sampai batas 120 detik sejak panggilan dimulai. Gunakan satu deployment aktif per akun Arilo.
