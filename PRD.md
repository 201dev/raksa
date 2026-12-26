# Raksa · Product Requirements Document

**Draf 0.4 · Sasaran MVP Tech League · Tim empat orang**

Raksa dirancang sebagai **Vertical SaaS untuk pengadaan toko komputer independen**. Setiap toko bekerja di ruang privat dengan dealer, bukti, dan kebijakannya sendiri. Reza membantu pemilik memeriksa penawaran, menjaga margin, dan mencari pengganti saat pasokan berubah. Pemilik memutuskan pembelian. Pembeli menyetujui perubahan janji. Raksa tidak mempertemukan penjual dengan pelanggan atau membagikan harga antartoko.

## 1. Pengguna dan keputusan

**Pengguna utama** adalah pemilik yang merangkap staf purchasing. Prioritaskan toko yang rutin mencari laptop berdasarkan permintaan pembeli lewat beberapa dealer dan menerima daftar harga terpisah. Ia harus memutuskan unit mana yang dapat dipesan, apa yang perlu ditanyakan, dan kapan sebaiknya menahan transaksi. Ia menanggung selisih biaya dan janji kepada pelanggan. Dealer mengonfirmasi penawaran melalui tautan terbatas. Pembeli hanya meninjau perubahan yang menyentuh kesepakatannya.

**Hipotesis masalah.** Pemilik sering membaca ulang chat, Excel, PDF, dan invoice untuk memahami varian, garansi, stok, dan harga. Tulisan “ready” di daftar lama belum membuktikan ada unit yang dicadangkan. Pembelian termurah dapat gagal ketika biaya lisensi atau tenggat baru diketahui setelah DP.

**Validasi yang masih diperlukan.** Targetkan 3–5 toko. Catat jumlah permintaan bulanan, waktu memeriksa penawaran sebelum DP, biaya input ulang, kesediaan dealer membuka tautan dan minat pilot berbayar per toko. Langganan per toko masih hipotesis. Dengan izin toko, telaah hingga 20 pesanan DP berurutan, termasuk yang lancar. Ukur berapa yang perlu konfirmasi ulang, penyebab, jumlah kontak, menit kerja aktif, kerugian dan waktu tunggu. Minta pemilik memperagakan dua kejadian jika tersedia. Tanyakan apakah reservasi sebelum DP sudah mencegah masalah. Jika insiden pasca-DP jarang, ukur ulang beban verifikasi sebelum penawaran. Jika keduanya kecil, tinjau ulang prioritas produk. Akses toko, frekuensi masalah dan dampak belum terbukti.

## 2. Pembeda Raksa · Investigate → Prevent → Recover

> “Sebelum saya menerima DP, apa yang belum pasti? Kalau stok berubah setelah DP, cari laptop yang masih memenuhi kesepakatan ini. Pertahankan harga, garansi, lisensi, tenggat dan margin. Kalau tidak aman, tunjukkan apa yang harus saya putuskan.”

| Kemampuan | Apa yang dikerjakan Reza | Apa yang dilihat pemilik |
| --- | --- | --- |
| Investigate | Menelusuri sumber, membedakan varian dan menguji klaim | Fakta dengan sumber yang bisa dibuka, konflik dan hal yang masih kosong |
| Prevent | Sebelum DP, periksa spesifikasi, biaya, stok dan tenggat. Pilih pertanyaan yang mengubah keputusan | Batas HPP, risiko, sumber dan hal yang perlu dikonfirmasi sebelum menjanjikan unit |
| Recover | Menilai ulang setelah bukti baru, mempertahankan syarat dan menyiapkan revisi | Selisih v1/v2, pihak yang harus menyetujui, status PO dan DP |

**Hipotesis pembeda.** Reza menelusuri klaim informal hingga sumbernya, menunjukkan risiko sebelum toko berjanji, lalu mencari pengganti ketika bukti berubah setelah DP. Investigate mendukung kedua situasi. Pemilik bisa langsung membuka salah satunya. Reza memilih pertanyaan susulan saat bukti ambigu. Kode menghitung biaya dan memeriksa batas transaksi. Data terstruktur lengkap dapat dinilai tanpa model.

## 3. Batas produk

**P0 untuk demo utuh.** Siapkan dua ruang kerja sintetis pada satu deployment dengan sesi pemilik terpisah. Demonstrasikan pemeriksaan sebelum DP dan pemulihan setelah DP untuk satu unit laptop. Gunakan beberapa dealer, katalog terbatas dan mata uang IDR. Dukung unggah XLSX tabular, tempel chat, pencarian riwayat dan catatan invoice terstruktur yang dimasukkan manual, persetujuan, tautan konfirmasi tanpa akun, revisi, serta PO internal yang dapat diekspor. Pemilik membagikan tautan dan berkas secara manual. Data demo sintetis.

**P1 setelah alur inti stabil.** Pendaftaran mandiri, impor PDF berteks, ekstraksi invoice otomatis, katalog, brosur, perbandingan publik, QR, penerimaan barang, nomor seri, pelunasan, dan penerbitan invoice. Membaca invoice lama tetap P0.

**Eksplorasi bersyarat.** Jika toko sering berebut satu unit untuk tiga pembeli, uji pemulihan beberapa pesanan. Reza mengekstrak fleksibilitas pembeli dan mencari bukti tambahan, pengoptimasi membagi unit tanpa duplikasi, manusia memutuskan perubahan. Untuk paket PC, cek PSU, casing dan GPU dengan aturan, lalu uji perubahan seperti unit bekas display atau komponen sudah dikirim. Keduanya di luar P0.

**Di luar cakupan awal.** Marketplace, penagihan langganan, manajemen staf dan cabang, integrasi wajib WhatsApp Business atau API distributor, OCR semua format, pengiriman pesan otomatis, pembayaran, refund, ERP penuh, serta jaminan stok langsung dari daftar harga.

### Keputusan teknis MVP

Tim membangun satu aplikasi TypeScript dengan React dan Vite di Vercel serta backend Convex Cloud. Reza memakai GLM 5.3 Flash melalui Arilo untuk memilih alat. Pada P0, model hanya menerima teks hasil ekstraksi atau masukan pengguna. Setiap akun Arilo dibatasi satu panggilan aktif. Jika layanan gagal setelah percobaan ulang yang diizinkan, Reza berhenti tanpa mengganti model atau penyedia. Satu workflow Convex melanjutkan kasus setelah respons manusia. Pemilik dapat menutup browser saat menunggu. Saat kembali, ia melihat status yang tersimpan termasuk kegagalan, tanpa memulai kasus kedua. Semua perubahan transaksi diperiksa ulang oleh server. Lihat [keputusan stack](docs/STACK.md) dan [arsitektur](docs/ARCHITECTURE.md).

## 4. Kebutuhan P0 dan kriteria penerimaan

Setiap baris P0 mengikat implementasi UI, server, dan tes. Kode E merujuk pada [skenario pengujian](docs/EVALUATION.md).

| ID | Kebutuhan | Diterima apabila | Uji |
| --- | --- | --- | --- |
| R01 | Simpan tujuan dan janji awal | Pemilik melihat syarat wajib, fleksibilitas, tenggat pasti, harga, DP terkonfirmasi dan versi. Ambiguitas ditanyakan sebelum penguncian | E01, E02 |
| R02 | Impor dan investigasi bukti | Klik harga membuka sel XLSX, baris catatan invoice atau pesan asal. Riwayat tidak otomatis membuktikan stok. Kesalahan ekstraksi bisa dikoreksi tanpa menghapus sumber | E02, E03 |
| R03 | Saring dan prioritaskan | Kode menghitung biaya dan menahan konflik. Reza menghindari pertanyaan pada opsi yang sudah gugur dan dapat berhenti pada opsi lengkap | E01, E04 |
| R04 | Klarifikasi dua arah | Pemilik menyetujui isi dan penerima sebelum tautan aktif. Dealer dapat membalas tanpa akun. Respons tersimpan dan pekerjaan dilanjutkan setelah refresh | E05, E06 |
| R05 | Susun ulang rencana | Perubahan membatalkan kandidat, menampilkan alasannya dan memicu pencarian atau eskalasi. Alternatif yang mengubah janji tampil terpisah | E07, E08 |
| R06 | Lindungi keputusan manusia | Pembeli melihat beda janji dan boleh menolak. Pemilik melihat biaya serta menyetujui PO tepat versi. Perubahan setelah persetujuan memblokir eksekusi lama | E08, E09 |
| R07 | Terbitkan hasil secara aman | Nomor PO unik per toko dan identitas toko tersimpan di snapshot ekspor. Satu PO aktif, kaitan ke PO terdahulu, DP dan v1 tetap utuh, ekspor dapat diulang. Sistem membedakan diterbitkan, dikirim dan diterima | E09, E10, E11 |
| R08 | Jejak dan pemulihan kegagalan | Pemilik dapat menelusuri tindakan, waktu, sumber, dan pengambil keputusan. Error, batas langkah, atau bukti tak cukup berakhir aman dan bisa dilanjutkan | E06, E12 |
| R09 | Pisahkan akses dan ukur dampak | Respons tiap peran memuat data yang diizinkan. Biaya dan metrik dapat dihitung per toko, kasus dan metode tanpa memublikasikan data privat | E05, E13, E14 |
| R10 | Ruang kerja privat | Sesi pemilik menentukan toko di server. Dua toko dapat memakai nomor pesanan sama. Pencarian Reza, tautan, reset demo dan ekspor tetap terisolasi | E13, E15 |
| R11 | Margin minimum bawaan | Pemilik mengatur margin toko. V1 menyimpan nilai yang dikonfirmasi. Perubahan bawaan hanya berlaku bagi pesanan baru | E01, E15 |
| R12 | Periksa penawaran sebelum DP | Dari kebutuhan, harga target, tenggat dan margin toko, tampilkan batas HPP, status tiap kandidat, bukti dan pertanyaan prioritas. Periksa ulang saat bukti berubah. Tanpa pesanan v1, DP, reservasi, pesan keluar atau PO | E03, E13, E16 |

## 5. Dua contoh MVP

**Sebelum DP · Prevent.** Target jual Rp10 juta dan margin minimum 6% membatasi HPP ke Rp9,4 juta. Dealer menawarkan Rp9,2 juta termasuk ongkir. Biaya lain diketahui nol, tetapi lisensi Office belum jelas. Reza membuka baris penawaran dan menyarankan pertanyaan “Apakah Office permanen termasuk? Jika belum, berapa tambahannya?” Tambahan Rp600 ribu membuat HPP Rp9,8 juta dan margin 2%. Pemilik melihat alasan penolakan sebelum membuat janji.

**Setelah DP · Recover.** Kasus sintetis [RQ-0281](evals/fixtures/RQ-0281.json) memakai harga terkunci Rp10 juta, DP Rp2 juta, margin minimum 6%, RAM minimal 16 GB, SSD minimal 512 GB, Office permanen, garansi resmi, warna abu-abu dan batas serah sebelum Jumat. HPP maksimal Rp9,4 juta.

1. Dealer A kehabisan stok. PO lama masih terbuka. Pemilik meminta Reza menyelamatkan pesanan. Penelusuran alternatif boleh berjalan sambil menunggu bukti pembatalan.
2. B menyebut “yang kemarin” Rp9,2 juta. Dua varian ditemukan. Pemilik menyetujui pertanyaan tentang SKU dan lisensi. Balasan mengungkapkan biaya lisensi Rp600 ribu. HPP Rp9,8 juta memberi margin 2%. B gugur.
3. C memiliki varian biru dengan HPP Rp9,3 juta dan margin 7%. Bukti reservasi harus menyebut pesanan yang benar. Reza menampilkan perubahan warna. Pemilik mengizinkan permintaan dan pembeli menyetujui perubahan.
4. Sesudah status PO A aman, pemilik mengotorisasi PO C. Jika seluruh fakta tetap berlaku, sistem menerbitkan PO dan v2. DP tetap Rp2 juta dan sisa Rp8 juta. Jika C naik menjadi Rp9,5 juta sebelum terbit, otorisasi gugur, v1 tetap aktif dan Reza harus mencari lagi atau eskalasi.

**Makna selesai.** Pemulihan pengadaan berarti PO pengganti yang valid telah diterbitkan dan bisa diserahkan oleh pemilik. Status ini tidak menyatakan unit sudah sampai, pembeli sudah lunas, atau dealer sudah menerima PO.

## 6. Keputusan kelayakan

Ukur pemakaian berulang lewat jumlah hari aktif dan pesanan yang diperiksa per toko per minggu selama pilot. Pisahkan pemeriksaan rutin dari pemulihan. Bandingkan waktu termasuk input ulang, biaya AI dan kerugian yang benar-benar terdokumentasi. Jangan menghitung selisih harga kandidat yang ditolak sebagai penghematan aktual.

Target internal awal adalah nol substitusi tanpa izin, nol PO ganda, penurunan waktu aktif pemilik minimal 30% dibanding manual, dan lebih banyak kasus kompleks terselesaikan dibanding baseline terbaik. Ukur penghentian aman secara terpisah dari keberhasilan pengadaan. Belum ada hasil eksperimen. Ikuti [protokol evaluasi](docs/EVALUATION.md) sebelum mengklaim manfaat.

**Pertanyaan untuk pemilik toko sebelum pilot.** Biaya apa saja masuk HPP? Berapa lama harga dan reservasi dianggap valid? Apakah dealer memberi bukti pembatalan dan hold? Siapa yang boleh mewakili pembeli? Apa kebijakan ketika semua alternatif gagal? Sampai dijawab, gunakan kebijakan konservatif [domain](docs/DOMAIN.md) hanya untuk prototipe.
