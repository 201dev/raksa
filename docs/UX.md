# Panduan pengalaman Raksa

Tujuan layar pertama adalah membantu pemilik menjawab tiga pertanyaan. Pesanan apa yang terancam? Bukti apa yang berubah? Keputusan apa yang perlu saya ambil?

## Ruang kerja pemilik

Tampilkan nama toko dari sesi pada antrean, ruang pesanan dan pengaturan. Siapkan dua akun demo terpisah. Bersihkan data tampilan ketika sesi berganti. Antrean menjadi beranda dengan tindakan “Periksa sebelum DP” dan “Pesanan baru”. Di pengaturan, pemilik melihat nama toko dan mengubah margin minimum bawaan. Tampilkan persen, simpan basis poin, jelaskan dampak hanya pada pesanan baru. Pratinjau v1 menampilkan margin dan batas HPP sebelum konfirmasi.

## Periksa sebelum DP

Masukkan kebutuhan laptop, harga jual target dan tenggat. Tinjau margin bawaan, pilih penawaran toko atau tambahkan XLSX dan chat tanpa nomor pesanan. Tampilkan batas HPP, hasil awal per kandidat, bukti yang bisa dibuka, waktu berlaku dan satu pertanyaan prioritas. Bedakan “Gugur”, “Perlu klarifikasi” dan “Lolos pemeriksaan awal”. Tampilkan “Unit belum dicadangkan” walau margin lulus. Biaya yang belum jelas tetap ditandai. Setelah pemilik menambahkan bukti, tampilkan apa yang berubah. Tidak ada tombol terbitkan PO atau konfirmasi DP di layar ini.

## Pemulihan setelah DP

**Antrean pesanan → ruang pesanan → tinjau bukti → izinkan pertanyaan → balasan dealer → tinjau revisi → persetujuan pembeli bila perlu → otorisasi PO → ekspor.**

1. **Antrean.** Urutkan kasus yang membutuhkan pemilik menurut kedekatan tenggat dan kedaluwarsa hold. Tampilkan nomor, janji serah, perubahan terakhir dan siapa yang ditunggu. Tawarkan impor daftar harga serta tempel pesan dari halaman pesanan.
2. **Ruang pesanan.** Pertahankan ringkasan kontrak di atas. Di layar lebar, letakkan kandidat di kiri dan aktivitas Reza di kanan. Di ponsel, tampilkan tindakan tertunda dahulu, lalu kartu kandidat dan riwayat. Selalu tampilkan versi dan waktu pemeriksaan.
3. **Laci bukti.** Tekan harga, lisensi, stok atau garansi untuk membuka nilai mentah, sumber, lokasi persis, cakupan, waktu dan konflik. Tunjukkan alasan klaim lama dikesampingkan. Koreksi manual meminta alasan dan mempertahankan riwayat.
4. **Meja persetujuan.** Tampilkan satu tindakan per keputusan, penerima, dampak, batas waktu dan versi. Mengedit draf membatalkan izin sebelumnya. Sediakan Tolak dan Kembali tanpa efek eksternal.
5. **Setelah penerbitan.** Tampilkan nomor PO, revisi aktif, tautan riwayat v1, DP yang sama, sisa tagihan dan tombol Unduh PO. Tampilkan “Siap dibagikan” sampai ada bukti pengiriman.

### Contoh ruang pesanan sebelum otorisasi

```text
RQ-0281    v1 aktif                           Perlu keputusan pemilik
Rp10.000.000   DP Rp2.000.000   Sisa Rp8.000.000   Sebelum Jumat

Reza menemukan unit biru. Pembeli sudah menyetujui perubahan warna.
PO lama dibatalkan dealer A. Lihat bukti pembatalan.

Dealer    HPP total      Margin    Status                     Bukti
A         —              —         Stok habis                 Chat 09.10
B         Rp9.800.000    2%        Lisensi melewati batas     Form 09.20
C         Rp9.300.000    7%        Ditahan hingga 15.00 WIB   XLSX & form

Rencana v2    Abu-abu → Biru     Harga dan tenggat tetap
[Tinjau sumber]    [Tolak]    [Setujui PO C · Rp9.300.000]
```

Detail waktu dan angka berasal dari [kasus sintetis](../evals/fixtures/RQ-0281.json). Tombol persetujuan hanya aktif jika server mengizinkan. Jika C berubah menjadi Rp9,5 juta, ganti tombol dengan “Periksa ulang”. Jelaskan bahwa margin turun ke 5% dan v1 masih aktif.

## Implementasi di React

- Buat halaman dengan React 19, Vite dan React Router. Rute target pemilik adalah `/orders` serta `/orders/:orderId`. Gunakan `/r#<token>` untuk formulir terbatas. Baca fragmen di klien dan kirim melalui action yang ditentukan di [arsitektur](ARCHITECTURE.md). Jangan simpan token ke localStorage atau analitik. Peran ditentukan oleh hasil validasi server.
- Gunakan langganan `useQuery` Convex untuk status kasus dan timeline. Tampilkan status memuat, data kosong, koneksi terputus, dan versi usang secara berbeda. Gunakan waktu server untuk keputusan. Saat koneksi terputus, tahan tindakan kritis dan baca ulang status sebelum mengizinkan interaksi.
- Gunakan `useMutation` untuk keputusan pemilik dan `useAction` untuk aktivasi atau respons tautan. Selama menunggu hasil, nonaktifkan klik berulang. Jangan menampilkan PO terbit atau persetujuan berhasil secara optimistis.
- Bangun panel dan dialog dengan shadcn/ui berbasis Radix UI, token warna Tailwind CSS 4, serta ikon Lucide React. Gunakan Motion hanya untuk perpindahan status yang terjadi dan hormati preferensi reduced motion. Pengguna tetap bisa menyelesaikan seluruh alur saat animasi mati.

## Dua pengalaman publik yang berbeda

| | Dealer | Pembeli |
| --- | --- | --- |
| Tujuan | Menjawab pertanyaan tentang satu penawaran | Menerima atau menolak satu perubahan janji |
| Terlihat | Referensi permintaan, model, jumlah, pertanyaan relevan | Ringkasan asli dan usulan, perubahan warna, harga jual, tenggat serta konsekuensi |
| Interaksi | Ready, kosong atau pre-order, SKU, rincian biaya, hold dan masa berlaku bila relevan, catatan bebas | “Setuju warna biru” atau “Tolak perubahan”, catatan opsional |
| Setelah kirim | Tanda terima balasan dan waktu | Tanda terima keputusan. Pembelian masih menunggu pemilik |
| Dilarang | Kontak pelanggan, tawaran pesaing, margin, DP, kunci internal | HPP, margin, identitas dealer, tautan dealer, catatan internal |

Kedua halaman dapat dibuka di ponsel tanpa akun melalui tautan terbatas. Jangan memuat pelacak pihak ketiga. Tautan basi memberi pesan singkat untuk meminta tautan baru kepada toko. Proses membaca saja tidak boleh mencatat keputusan.

## Status dan bahasa

| Situasi | Pesan atau tindakan |
| --- | --- |
| Belum ada bukti | “Tambahkan daftar harga atau tempel pesan dealer.” |
| Sedang berjalan | Tampilkan langkah aktual, sumber dan waktu. Jangan mengarang aktivitas untuk loading |
| Menunggu | “Menunggu Dealer B mengonfirmasi lisensi.” Tampilkan waktu terakhir dan tindakan alternatif |
| Konflik | “Ada dua varian dengan RAM berbeda.” Buka kedua sumber |
| Gagal atau buntu | Sebutkan bukti yang kurang, berikan opsi coba lagi atau tinjau manual |
| Tidak ada opsi aman | “Semua opsi melewati tenggat. Pesanan belum diubah.” |
| Tindakan basi | Pertahankan draf lokal untuk dibandingkan dan minta pemilik membaca data terbaru |

## Identitas visual dan penerimaan

Gunakan Forest & Honey. Hijau `#236B52` untuk aksi utama dengan teks putih, tinta `#19352F` untuk konten, latar `#FAF8F2`, mint `#A8D5BA` dan madu `#F5B84B` untuk penanda dengan teks gelap. Gunakan angka tabular, Rupiah Indonesia dan format waktu WIB. Gabungkan label, ikon dan warna. Pastikan fokus keyboard terlihat, dialog mengembalikan fokus, tombol mudah disentuh, dan informasi status terbaca pembaca layar. Uji lebar 360 px dan 1280 px serta pembesaran 200%.

Reza adalah rakun chibi tanpa topi dengan rompi hijau, lengan pendek dan garis tipis. Lihat [lembar karakter](../assets/reza/Reza-Character-Sheet.svg) di `assets/reza/`. Pakai 05 untuk Siap, 06 Menyelidiki, 07 Berpikir, 08 Dapat ide, 09 Menunggu, 10 Berhasil. Verifikasi aset ikut rilis bila dipakai. Gunakan teks status mandiri dan alt kosong untuk ilustrasi dekoratif. Ekspresi gembira hanya setelah transaksi berhasil. Jangan tampilkan gambar besar di atas rincian yang dibutuhkan untuk menyetujui pembelian.

Untuk mengubah ilustrasi, edit [draw.py](../assets/reza/draw.py) lalu jalankan `python3 assets/reza/draw.py` dari akar repo. Skrip ini menimpa seluruh SVG Reza, termasuk lembar karakter.
