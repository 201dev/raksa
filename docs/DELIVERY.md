# Rencana pengerjaan dan demo

Bahan koordinasi empat anggota. Pembagian dan tanggal kerja berikut adalah usulan. Gunakan [PRD](../PRD.md) untuk cakupan. Jalur kritis mencakup pemeriksaan sebelum DP (R12) dan pemulihan satu pesanan end-to-end dengan satu balasan yang benar-benar mengubah keputusan.

## Penanggung jawab dan titik temu

| Peran | Milik utama | Bukti siap diintegrasikan |
| --- | --- | --- |
| 1 · Produk dan frontend | React, Vite, React Router, Tailwind CSS, shadcn/ui, validasi toko | Ruang pesanan reaktif, bukti dan persetujuan dapat dipakai di ponsel dan desktop |
| 2 · Backend dan transaksi | Convex Database, schema, query, mutation dan aturan domain TypeScript | Tes margin, dua penerbitan paralel, revisi serta DP lulus |
| 3 · AI dan evaluasi | GLM 5.3 Flash melalui Arilo, Zod, dispatcher alat, A/B/C | Dua balasan berbeda menghasilkan langkah yang relevan dan biaya tercatat |
| 4 · Workflow dan integrasi | Convex Workflow, ExcelJS, tautan, Vercel dan Playwright | Respons kedua melanjutkan kasus setelah tab pemilik ditutup. Impor dapat ditelusuri |

Anggota 3 dan 4 berpasangan sejak hari pertama. Anggota 1 menyiapkan antarmuka publik, anggota 2 menangani izin token dan ekspor pdf-lib bersama anggota 4. Semua anggota meninjau satu area di luar bagiannya dan bergantian menjelaskan alur.

## Uji integrasi hari pertama · 26 Desember

Gunakan [stack yang dipilih](STACK.md), dua sesi browser, data sintetis minimal dari [RQ-0281](../evals/fixtures/RQ-0281.json), dan deployment dev Convex. Mulai dengan dua penawaran terstruktur. Parser dan desain akhir tidak perlu selesai untuk tes ini. Simpan jejak yang sudah disamarkan.

- [ ] GLM 5.3 Flash melalui Arilo benar-benar meminta pencarian melalui function calling. Dispatcher memvalidasi parameter dan menjalankan fungsi internal Convex.
- [ ] Hasil pencarian pertama memengaruhi alat atau keputusan berikut. Ulangi dengan satu SKU yang jelas dan dua varian ambigu untuk menguji perbedaan.
- [ ] Workflow menyimpan draf dan berhenti pada persetujuan pemilik. Tidak ada inferensi tambahan selama menunggu. Tautan belum aktif sebelum izin.
- [ ] Sesudah izin, bagikan tautan uji secara manual dan tutup tab pemilik. Balasan dari sesi kedua membangunkan workflow lewat event yang benar, satu kali.
- [ ] Reza mengubah langkah setelah balasan bebas mengungkapkan biaya lisensi. Periksa bukti, hasil kalkulasi dan status kasus setelah tab dibuka kembali.

**Prasyarat model.** Verifikasi ID GLM 5.3 Flash di Arilo, akses akun dan kuota sebelum pengujian. Atur `ARILO_API_KEY` dan `ARILO_MODEL` hanya di backend Convex. Periksa bahwa bundel Vite tidak memuat klien atau kunci Arilo.

**Kriteria lanjut.** Simpan ID run, versi, latensi, biaya dan hasil setiap butir. Jika ada yang gagal, selesaikan hambatan pada adapter Arilo, deployment atau kontrak event lebih dahulu. Gunakan adapter tiruan hanya untuk membuka pekerjaan paralel UI dan domain. Uji tiruan tidak dihitung sebagai keberhasilan integrasi.

## Urutan integrasi yang disarankan

| Waktu kerja WIB | Sasaran | Kriteria keluar |
| --- | --- | --- |
| 26 Des 2026 | Bootstrap Bun, deploy React dan Convex, uji integrasi Reza | Lima butir di atas diuji dan kegagalan dicatat. Mulai validasi toko dengan izin |
| 27–28 Des | Dua sesi toko, margin bawaan, order, DP, bukti, aturan biaya, alat dasar dan idempotensi | Satu kasus bisa diperiksa dan ditahan. Tes angka batas dan otorisasi lulus |
| 29–30 Des | Impor XLSX, chat dan catatan invoice, pencarian, UI investigasi dan pemeriksaan sebelum DP | Setiap klaim bisa ditelusuri ke lokasi sumber. Reza membedakan dua varian |
| 31 Des | Persetujuan lengkap, token serta resume lintas sesi | Balasan, penolakan, kedaluwarsa dan replay menghasilkan satu transisi sah |
| 1–2 Jan 2027 | Recovery lengkap, pembatalan lama, revisi dan ekspor PO | Dua akhir berbeda, validasi ulang biaya dan DP tetap utuh |
| 3 Jan | Integrasi ujung ke ujung dan pembekuan fitur internal | P0 berjalan di deployment. Uji E15 dan E16 di dua toko sebelum pembekuan. Sisa waktu untuk perbaikan dan pembuktian |
| 4 Jan | Tes keselamatan, benchmark A/B/C dan manual bila tersedia | Laporkan hasil riil dan kegagalan. Prioritaskan perbaikan yang menghalangi demo aman |
| 5 Jan | Versi rilis, dokumentasi, video, proposal dan poster | Commit, deployment dan video sama. Jika kode berubah, verifikasi dan rekam ulang |
| 6 Jan | Waktu cadangan, pemeriksaan akhir dan pengumpulan | Tautan serta kuota diuji dari sesi bersih sebelum tenggat |

Jika waktu sempit, tunda modul P1 dan animasi. Pertahankan pembuktian investigasi, klarifikasi, perubahan rencana, persetujuan, tindakan nyata, dan penanganan gagal. Catat fitur P0 yang belum selesai secara terbuka.

## Skenario latihan sekitar 170 detik

Mulai dengan pemeriksaan sebelum DP mandiri, lalu buka pesanan lain yang sudah punya DP. Gunakan kasus [RQ-0281](../evals/fixtures/RQ-0281.json) dengan sesi pemilik, dealer dan pembeli terpisah. Siapkan data latihan dengan tanggal relatif terhadap jam demo atau gunakan jam simulasi yang diberi label. Waktu Januari di fixture tidak boleh dipakai apa adanya untuk hold live yang sudah basi. Reset hanya ruang sintetis milik sesi. Model harus benar-benar menjalankan alat.

| Detik | Yang ditampilkan | Bukti yang dicari |
| --- | --- | --- |
| 0–15 | Investigate dan Prevent. Buka penawaran Rp9,2 juta dan biaya Office yang belum jelas | Sumber, batas HPP Rp9,4 juta, pertanyaan prioritas, tanpa transaksi |
| 15–35 | Recover. Buka RQ-0281 v1 dengan DP Rp2 juta dan chat stok A habis. Pertahankan harga | Janji awal dan status PO lama terpisah |
| 35–60 | Reza mencari tiga daftar harga, riwayat dan invoice | Alat aktual, dua varian, lokasi sumber |
| 60–80 | Pemilik menyetujui draf klarifikasi B, membuka tautan di sesi dealer | Persetujuan terjadi sebelum aksi |
| 80–100 | Dealer menulis bahwa Office trial dan lisensi menambah Rp600 ribu | Balasan memicu penilaian ulang, margin menjadi 2% |
| 100–125 | Reza beralih ke C. Pemilik mengizinkan permintaan, dealer mengonfirmasi hold. Tunjukkan bukti pembatalan A dan verifikasi pemilik | Harga total, reservasi, ETA dan perubahan warna |
| 125–150 | Pemilik mengizinkan tautan pembeli. Pembeli menyetujui warna biru. Pemilik meninjau PO dan mengotorisasi biaya | Pembeli tidak melihat HPP. Dua otoritas terpisah |
| 150–170 | Terbitkan dan unduh PO, periksa v2, DP asli dan sisa Rp8 juta | Nomor PO tunggal, jejak, margin 7%. Hanya tampilkan dampak yang benar-benar diukur |

Latihan kedua memakai perubahan harga sebelum penerbitan. Tunjukkan penolakan otorisasi lama. Saat final, undang juri mencoba jawaban dealer yang berbeda. Jika alat gagal, tampilkan kegagalan sebenarnya dan prosedur lanjut manual.

## Daftar periksa kompetisi

Rujukan tim adalah panduan Software Development Tech League halaman 7 dan 16–24. PDF panitia disimpan di luar repo. Cek kembali template panitia saat pengumpulan.

- [ ] **Implementasi.** Tujuan tingkat tinggi, pemecahan tugas, pemanggilan alat nyata, keputusan manusia sebelum aksi kritis. Prioritas preliminary meliputi agen dan manusia 25%, fungsi 20%, masalah dan nilai 20%, arsitektur 15%, UX dan poster 10%, dampak 10%.
- [ ] **Proposal.** Template resmi, Vertical SaaS per toko, masalah dan bukti lapangan, **Investigate → Prevent → Recover**, diagram arsitektur, alur, model dan alat aktual, versi dependensi, pembagian kerja, dampak serta keterbatasan. PDF maksimal 10 MB, isi maksimal 10 halaman, pustaka IEEE maksimal 1, lampiran maksimal 5 dengan 3–6 tangkapan layar aplikasi berjalan.
- [ ] **Repo dan deployment.** Repo publik, README berisi judul, fitur, stack, prasyarat, variabel lingkungan, langkah mulai, contoh, akses demo, lisensi dan pengakuan. Uji dari clone bersih. Audit file privat, rahasia dan hak pakai aset. Jangan sertakan otomatis seluruh folder eksplorasi.
- [ ] **Video.** Satu rekaman layar berkelanjutan 90–180 detik, minimal 720p, versi yang sama dengan kode dan deployment. Pakai data sintetis atau terbuka sesuai lisensi. Uji akses video dari browser tanpa sesi.
- [ ] **Poster dan orisinalitas.** Poster potret 1080 × 1350 JPG/PNG maksimal 5 MB, QR menuju preview tanpa login. Pakai identitas tim, judul, UI dan fitur atau arsitektur. Surat template resmi ditandatangani ketua, PDF maksimal 2 MB. Deklarasikan bantuan AI dan atribusi. Tinjau hak pakai, riwayat karya serta kontribusi inti seluruh anggota.
- [ ] **Pembekuan.** Batas preliminary 6 Januari 2027 pukul 23.59 WIB. Simpan SHA rilis. Sesudahnya ikuti larangan perubahan kode, arsitektur dan fitur. Operasi pemeliharaan yang diperbolehkan mencakup restart, redeploy commit yang sama, perpanjangan layanan, kuota dan reset akun demo sintetis.
- [ ] **Jika finalis.** Pitch deck sebelum 16 Januari 2027 pukul 23.59 WIB, PDF maksimal 20 MB dan 15 slide di luar sampul dan lampiran. Cantumkan dependensi, lisensi dan deklarasi AI. Final 17 Januari, 10 menit presentasi dan demo dilanjutkan 10 menit tanya jawab. Siapkan video cadangan dan latihan beralih dalam 2 menit saat gangguan.
- [ ] **Ketersediaan.** Pertahankan aplikasi, video dan preview QR hingga setidaknya 19 Januari 2027 pukul 23.59 WIB. Cek ulang kuota model dan layanan tanpa mengubah versi.

## Latihan tanya jawab

- **Mengapa agen?** Tunjukkan saat balasan mengubah pencarian berikutnya. Sajikan hasil A/B/C dan biaya jika tersedia. Untuk kasus lengkap, jelaskan mengapa aturan saja cukup.
- **Apa yang terjadi jika Reza salah?** Buka sumber, tunjukkan validator server dan coba terbitkan dengan keputusan usang.
- **Apa dampaknya?** Pisahkan waktu aktif dari waktu menunggu dealer dan tunjukkan penyebut kasus. Jika hanya ada simulasi, katakan demikian.
- **Seberapa nyata integrasinya?** Peragakan mutasi DB, balasan dari sesi lain, penerbitan serta ekspor PO. Distribusi tautan dan pengiriman berkas masih manual.
