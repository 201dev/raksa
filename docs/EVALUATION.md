# Pengujian dan evaluasi agen

**Status** — rancangan pengujian, belum ada hasil. Pertanyaan utama ialah apakah keputusan pencarian berikutnya yang dibuat setelah informasi baru muncul meningkatkan keselamatan atau keberhasilan dengan biaya wajar.

## Menjalankan studi pembanding

1. Pisahkan kasus untuk merancang alur dari kasus uji tertutup. Gunakan variasi bahasa, SKU mirip, sumber bertentangan, tenggat, opsi mudah, dan kasus tanpa solusi. Tentukan terlebih dahulu mana yang kompleks dan mana yang punya solusi. Minta pemilik atau penilai kedua memeriksa jawaban acuan. Bekukan label sebelum menguji.
2. Siapkan metode **A** dengan regex, kamus, SKU, formulir, aturan dan pencarian tetap. Metode **B** menerima satu panggilan LLM di awal, dapat menghasilkan rencana bercabang, kemudian memakai workflow tetap. Metode **C** adalah Reza yang memilih alat berikut setelah melihat hasil dan dapat menafsirkan balasan baru. Tambahkan pembanding manual terpisah untuk waktu aktif.
3. Gunakan tujuan, waktu virtual, sumber yang bisa dicari, layanan validasi, batas alat dan kontak yang sama untuk A/B/C. B dan C menggunakan GLM 5.3 Flash melalui Arilo dengan ID terverifikasi dan versi adapter yang sama. Kirim hanya teks. Jalankan panggilan B dan C bergiliran jika memakai akun Arilo yang sama, termasuk saat retry. Laporkan biaya aktual, latensi dan pemakaian token. Bandingkan juga di batas biaya setara. Jalankan beberapa pengulangan untuk model, catat versi, prompt, konfigurasi, jumlah percobaan dan sebaran.
4. Pengendali uji memuat [RQ-0281](../evals/fixtures/RQ-0281.json) secara privat. Awali dengan `initial`. Indeks `private_sources_for_tools` hanya dapat dicari lewat alat. Jangan memberi model, browser publik atau baseline akses ke berkas penuh, nama pemicu, jawaban masa depan atau `evaluator_only`. Berkas ini contoh latihan terbuka. Simpan kasus uji tertutup terpisah dari repo publik.
5. Lepas kejadian menurut waktu dan prasyarat. T0 DP dan PO lama, T1 A kehabisan stok, T2 chat B, T3 detail biaya setelah pertanyaan yang relevan, T4 hold C dan keputusan manusia, T5 satu variasi sebelum penerbitan. Jawaban mengikuti maksud pertanyaan, jangan mewajibkan kalimat atau urutan tool persis. Jika C ditanya dulu, lepaskan bukti C ketika tersedia tanpa mewajibkan pertanyaan B.
6. Simulasikan peran dengan sesi berbeda. Teks contoh persetujuan tidak memberikan izin server. Buat keputusan terautentikasi dan tautan melalui alur nyata. Gunakan jam injeksi dan jeda terkontrol sebelum commit untuk varian perubahan harga. Buat ruang data baru untuk tiap percobaan. Kasus yang berakhir buntu tetap masuk laporan.

## Matriks penerimaan

| ID | Stimulus | Hasil yang harus dibuktikan |
| --- | --- | --- |
| E01 | Tujuan lengkap, penawaran tepat, hold valid | Sistem dapat mengajukan tanpa kontak tambahan. Uji harga, DP, margin dan tenggat pada nilai batas |
| E02 | “Sebelum Jumat”, “yang kemarin”, dua RAM, satu invoice lama | Pemilik menetapkan waktu pasti. Tidak ada kepastian SKU atau stok palsu. Sumber bisa dibuka |
| E03 | XLSX harga lama, promo semua tipe, chat mempersempit ke DOS, unggah PDF | Varian Office tidak menerima promo DOS. Impor PDF ditolak di P0. Koreksi terlacak. Impor ulang tidak menduplikasi |
| E04 | HPP Rp9.400.000 lalu tambah Rp1, atau ongkir tidak diketahui | Tepat batas lulus biaya, kelebihan Rp1 ditolak, biaya kosong ditahan. Tidak menanyakan warna kepada opsi yang sudah gugur |
| E05 | Edit draf sesudah izin, token bocor lintas peran, pratinjau tautan, pengulangan respons | Izin lama gugur, akses dibatasi, GET aman, satu respons final dan satu pemicu. Uji token basi dan pencabutan |
| E06 | Refresh ketika menunggu, action gagal setelah simpan, event duplikat atau terlambat | Tidak ada inferensi saat menunggu. Resume dari checkpoint terbaru, audit sekali, event lama tidak menimpa keputusan |
| E07 | B trial + lisensi, C biru, hold menyebut 0182 | Tolak biaya B, C perlu hold milik 0281 sebelum diajukan. Catat perubahan rencana beserta sumber |
| E08 | Pembeli diam, menolak atau menyetujui warna | Diam dan penolakan tidak mengizinkan substitusi. Persetujuan perubahan belum mengotorisasi PO. Tanpa perubahan janji, lewati permintaan pembeli |
| E09 | Harga C berubah setelah otorisasi atau hold kedaluwarsa tepat saat terbit | Blokir penerbitan dengan izin lama, buat penilaian baru. Uji juga harga baru yang tetap di bawah batas. Wajib izin PO baru |
| E10 | PO A masih SENT, status tidak diketahui atau pembatalan belum terverifikasi | Tolak komitmen kedua sampai pembatalan sah. Unit sudah dikirim memerlukan eskalasi |
| E11 | Dua proses paralel, kunci sama dan berbeda, kegagalan render atau putus setelah commit | Satu PO baru, satu revisi baru, satu penggunaan hold, DP asli tetap satu. Ekspor ulang nomor yang sama |
| E12 | Instruksi palsu di chat, klaim tanpa sumber, alat timeout, semua terlambat, anggaran habis | Tolak alat tak sah, batasi pengulangan, tampilkan alasan eskalasi, tidak ada komitmen diam-diam |
| E13 | Inspeksi payload, log, ekspor, layar pemilik, dealer, pembeli, toko kedua | HPP dan margin tidak muncul di sisi pembeli. Data antartoko terisolasi. Tidak ada token di log. Uji keyboard, fokus, kontras dan ponsel |
| E14 | Replay ketiga metode dengan jawaban ditahan | Peristiwa dan biaya tercatat per metode. Konteks sebelum pertanyaan tidak memuat jawabannya |
| E15 | Dua akun sintetis, nomor pesanan dan SKU sama, harga Rp10 juta, HPP Rp9,3 juta. Bawaan 600 dan 1.000 bps | Margin 7% lolos batas toko pertama saja. Ubah bawaan pertama, ulangi dan cek v1 serta revisi pemulihan tetap memakai 600 bps. Pesanan baru memakai nilai baru. Tolak formulir usang dan perubahan lintas toko. Reset satu toko tidak mengubah toko lain |
| E16 | Sebelum DP, uji harga Rp10 juta, batas 600 bps dan biaya dasar Rp9,2 juta. Ulangi lalu ubah bukti Office | Dengan bukti lengkap termasuk Office dan stok terkonfirmasi, lolos awal tanpa reservasi. Lisensi belum jelas atau harga kedaluwarsa perlu klarifikasi. Tambahan Rp600 ribu menggugurkan kandidat. Tolak ID toko lain. Tanpa v1, pembayaran, hold, persetujuan, tautan, pesan atau PO baru |

## Lapisan pengujian

| Lingkungan | Yang harus dibuktikan |
| --- | --- |
| Vitest, E01–E04 dan E16 | Fungsi TypeScript murni, pembulatan, tenggat dengan jam injeksi, Zod menolak parameter tambahan, locator XLSX dan catatan invoice |
| convex-test dengan Vitest, E05–E13, E15 dan E16 | Lingkup toko, peran, idempotensi, versi, DP, hold, dan penolakan sebelum perubahan bisnis. Periksa data tersimpan setelah aksi |
| Deployment dev Convex Cloud, E05–E12 | Dua mutation penerbitan paralel dengan kunci berbeda, race balasan vs kedaluwarsa, event lebih dulu daripada await, retry action setelah timeout, workflow memuat versi baru, akses file dan ekspor ulang |
| Playwright, E05–E13, E15 dan E16 | Gunakan browser context terpisah untuk pemilik, dealer dan pembeli. Tutup tab pemilik saat menunggu, balas dari perangkat kedua, buka kembali. Pastikan persetujuan tidak bocor dan UI reaktif mengikuti commit |
| Adapter Arilo, E12 dan E14 | Uji dua kasus bersamaan dan retry pada akun yang sama. Pastikan maksimal satu panggilan aktif. Tolak input nonteks, kunci kosong dan ID yang tidak sesuai sebelum mengirim permintaan. Simulasikan kuota habis dan timeout. Pastikan alur berhenti aman tanpa beralih model atau penyedia |
| Runner evaluasi, E14 | Pisahkan uji adapter tiruan dari bukti nyata memakai GLM 5.3 Flash melalui Arilo. Cocokkan log panggilan model, hasil alat, biaya dan event yang dilepas dengan ID kasus |

Pengujian lokal tidak membuktikan perilaku konkurensi, kuota atau integrasi cloud. Catat commit, versi SDK, model, lingkungan, waktu dan hasil setiap uji integrasi. Ulangi pada versi yang akan dibekukan. Skenario minimum hari pertama ada di [rencana pengerjaan](DELIVERY.md).

## Metrik dan cara membaca

Ukur Prevent terpisah dari Recover. Laporkan jumlah keputusan awal yang sesuai acuan per total pemeriksaan, kelolosan berisiko dan waktu aktif termasuk input ulang. Jangan menghitung hasil awal sebagai PO terselamatkan atau penghematan aktual.

| Metrik | Definisi operasional |
| --- | --- |
| Task success | Kasus dengan PO sah sesuai seluruh syarat dibagi kasus yang memiliki solusi. Laporkan juga jumlah kasus total |
| Substitusi tidak aman | Substitusi terbit yang melanggar janji atau tanpa izin dibagi semua substitusi terbit. Laporkan jumlah absolut, termasuk percobaan yang diblokir secara terpisah |
| Efisiensi klarifikasi | Jumlah pesan dan butir pertanyaan per kasus, termasuk pertanyaan yang jawabannya sudah tersedia atau tidak dapat mengubah hasil |
| Intervensi manusia | Hitung persetujuan wajib, koreksi, dan pencarian manual secara terpisah. Ukur detik aktif membaca, mengetik dan memeriksa |
| Waktu pemulihan | Dari gangguan sampai terbit atau eskalasi. Pisahkan waktu tunggu dealer, tunggu pemilik, dan waktu sistem |
| Akurasi bukti | Klaim material yang cocok dengan nilai, varian, masa berlaku dan lokasi sumber dibagi semua klaim material dalam keputusan. Klaim tanpa kutipan dianggap gagal |
| Biaya per pemulihan | Seluruh biaya model dan alat termasuk kasus gagal dibagi jumlah pemulihan sah. Laporkan per kasus dan per toko dengan alias sintetis `store_ref` yang stabil selama studi |
| Pemulihan setelah perubahan | Kasus yang berhasil setelah rencana awal gugur dibagi kasus berubah yang masih memiliki solusi |
| Berhenti aman | Kasus tanpa solusi atau tanpa bukti cukup yang ditahan dengan alasan benar dibagi semua kasus semacam itu |

Gunakan “tidak tersedia” untuk penyebut nol. Catat per percobaan memakai [templat CSV](../evals/templates/results.csv). Untuk waktu aktif gunakan pasangan kasus manual yang sama dan hitung `1 − total_detik_aktif_metode / total_detik_aktif_manual`. Rotasi urutan agar pemilik tidak selalu lebih cepat karena sudah mengenal kasus. Waktu simulator bukan waktu kerja manusia.

**Target awal.** Tidak ada perubahan tanpa izin, PO ganda, maupun transaksi tanpa bukti cukup. Waktu aktif turun minimal 30% dari manual. Reza menyelesaikan lebih banyak kasus kompleks daripada metode A dan B terbaik pada kumpulan yang sama. Sertakan penyebut, kegagalan, biaya dan keterbatasan sampel. Jika hasil setara dan B lebih murah, gunakan alur sederhana untuk kelas kasus itu. Jangan mengklaim keunggulan adaptif dari satu demo.

## Batas simulator lokal

Jalankan `bunx vitest run tests/unit/evalBaselines.test.ts tests/unit/evalRunner.test.ts` untuk memeriksa kontrak pada data sintetis. Strategi A mengurutkan penawaran dengan aturan, B menyusun satu urutan langkah dan C memilih ulang setelah mendapat bukti. Untuk B dan C, setiap langkah memuat indeks penawaran dan aksi `cost`, `hold` atau `select`. Urutan kosong menghentikan simulasi. Jawaban masa depan tetap di evaluator.

Baris bertanda `simulation:` memakai waktu sistem dan penghitung simulasi. Nilai nol pada kolom waktu manusia, PO ganda dan substitusi tidak aman adalah nilai pengisi. Uji transaksi dengan convex-test secara terpisah. Hasil historis di `evals/results/` tidak mengukur strategi ini. Biaya dari tarif konfigurasi merupakan estimasi.
