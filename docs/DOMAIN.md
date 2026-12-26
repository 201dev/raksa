# Aturan domain dan transaksi

Acuan untuk R01–R12 di [PRD](../PRD.md). Kebijakan di bawah adalah rancangan MVP untuk diuji dengan toko. Gunakan satu pemeriksa deterministik untuk UI, alat Reza, persetujuan, dan penerbitan. Selalu kirim kode alasan bersama hasilnya.

## Kebijakan toko

Pemilik menetapkan margin minimum bawaan dalam basis poin. Saat membuat v1, server memeriksa toko dan nilai yang dilihat pemilik. Jika bawaan berubah sejak formulir dibuka, minta konfirmasi ulang. Jika kosong, minta nilai eksplisit. Salin nilai ke revisi dan pertahankan saat pemulihan. Mengubah bawaan tidak mengubah pesanan, persetujuan atau PO lama. Biaya wajib dan aturan bukti tetap berlaku untuk semua toko.

## Pemeriksaan sebelum DP (R12)

Gunakan harga target dan margin toko yang dikonfirmasi. Periksa SKU, kondisi, lisensi, garansi, biaya, stok, validitas harga dan waktu siap. Dahulukan pelanggaran pasti (“Gugur”), lalu bukti kurang, konflik atau kedaluwarsa (“Perlu klarifikasi”). Jika semua syarat awal terpenuhi dan stok terkonfirmasi untuk SKU serta waktu yang tepat, tampilkan “Lolos pemeriksaan awal”. Selalu tampilkan status reservasi terpisah. Stok LISTED saja perlu klarifikasi.

Hasil bersifat informatif. Jangan gunakan status transaksi ELIGIBLE, mengarang ID pesanan atau meminjam hold dari pesanan lain. Saat membuat pesanan, periksa ulang syarat dan bukti. Aturan hold, persetujuan dan penerbitan di bawah tetap berlaku penuh.

## Janji yang dijaga

- **Order** menyimpan identitas pesanan dan menunjuk revisi aktif. **OrderRevision** menyimpan versi kesepakatan, spesifikasi wajib, batas biaya, harga jual, tenggat, warna, dan atribut yang boleh dinegosiasikan. Kata “sebelum Jumat” membutuhkan tanggal, jam dan zona yang dikonfirmasi. Gunakan waktu siap diambil di toko, termasuk transit dan persiapan.
- **DP** adalah entri pembayaran terkonfirmasi oleh pemilik dengan bukti dan referensi unik. Kaitkan ke order. Revisi tidak mencatat DP kedua. Model tidak boleh menyatakan dana masuk. Refund, koreksi kas dan pelunasan memerlukan proses toko terpisah.
- **Offer** mengacu satu dealer, SKU tepat, kondisi, kuantitas, komponen biaya dan masa berlaku. **Hold** adalah bukti reservasi dengan referensi dealer, SKU, order, jumlah, waktu kedaluwarsa dan sumber. “Bisa di-hold” hanya tawaran untuk meminta reservasi.
- **Plan** adalah usulan atas revisi aktif. Bedakan pindah dealer dengan barang yang sama dari perubahan janji. P0 hanya menawarkan negosiasi warna bila diizinkan. Harga jual, syarat minimum, jenis garansi, lisensi dan tenggat tetap. Perubahan lain harus dieskalasikan.
- **PO** adalah komitmen pembelian bernomor. Rencana, persetujuan, unduhan, dan pengakuan dealer adalah kejadian berbeda. Simpan kaitan pengganti ke PO sebelumnya dan alasan penggantian.

## Biaya dan waktu

Semua uang integer rupiah nonnegatif, harga jual positif, DP tidak melebihi harga jual, margin minimum dalam rentang 0–10.000 basis poin. Gunakan aritmetika aman terhadap overflow. Dalam P0 kuantitas satu.

```text
hpp = harga_unit + ongkir + lisensi_tambahan + biaya_lain
layak_margin = (harga_jual - hpp) * 10000 >= harga_jual * minimum_bps
hpp_maksimum = floor(harga_jual * (10000 - minimum_bps) / 10000)
sisa_tagihan = harga_jual - dp_terkonfirmasi
```

Nilai nol berarti sudah diketahui gratis atau termasuk harga, disertai bukti. Nilai kosong belum diketahui. Jika biaya yang sudah pasti saja melebihi batas dan semua tambahan nonnegatif, tolak tanpa menunggu sisa rincian. Persentase tampilan boleh dibulatkan setelah perbandingan. DP hanya mengurangi sisa tagihan.

| Harga jual | Minimum | HPP | Keputusan biaya |
| --- | --- | --- | --- |
| Rp10.000.000 | 600 bps | Rp9.400.000 | Lulus tepat 6% |
| Rp10.000.000 | 600 bps | Rp9.400.001 | Tolak walau tampilan dibulatkan ke 6% |
| Rp10.000.000 | 600 bps | Rp9.200.000 + Rp600.000 | Tolak pada 2% |
| Rp10.000.000 | 600 bps | Rp9.300.000 | Lulus pada 7%, periksa syarat lain |

Simpan instan UTC, tampilkan WIB dengan tanggal. Untuk “sebelum”, gunakan `ready_at < deadline_exclusive`. Harga, hold, tautan dan persetujuan hanya sah saat `now < expires_at`. Tepat di batas berarti kedaluwarsa. Tanpa waktu berlaku yang diperlukan, minta konfirmasi. Uji menggunakan jam server yang bisa dikendalikan.

## Dari klaim menjadi keputusan

| Status | Kapan dipakai | Tindakan |
| --- | --- | --- |
| LISTED | Hanya tertera di sumber | Cari SKU dan bukti mutakhir |
| CONFIRMED | Dealer menyatakan stok untuk SKU, jumlah dan waktu tertentu | Minta hold bila kandidat masih relevan |
| HELD | Dealer mencadangkan unit bagi order ini sampai waktu tertentu | Validasi lagi saat penerbitan |
| EXPIRED / UNAVAILABLE | Waktu habis, dilepas, atau dealer membatalkan | Larang pemakaian, catat sebab |

Status ketersediaan terpisah dari keputusan kandidat. Kumpulkan semua alasan, pilih urutan pemeriksaan berikut.

1. **REJECTED** untuk pelanggaran pasti seperti `MARGIN_LOW`, `LATE`, `SPEC_MISMATCH`, `OUT_OF_STOCK`. Abaikan pertanyaan kosmetik yang tidak akan mengubah hasil. Evaluasi lagi jika ada penawaran atau bukti yang mengubah pelanggaran.
2. **NEEDS_EVIDENCE** untuk `UNKNOWN_COST`, `AMBIGUOUS_SKU`, `CONFLICT`, `STALE_PRICE`, `NO_HOLD`, `HOLD_WRONG_ORDER` atau waktu tiba belum pasti. Tunjukkan apa yang kurang, hindari mengambil reservasi orang lain.
3. **NEEDS_CONSENT** bila semua syarat keras dan bukti lulus tetapi warna yang dijanjikan berubah. Bandingkan sebelum dan sesudah. Persetujuan pembeli hanya berlaku untuk perubahan itu.
4. **ELIGIBLE** untuk ditinjau pemilik setelah semua syarat lulus. Urutkan kandidat tanpa perubahan janji terlebih dahulu, lalu sesuai prioritas pemilik, misalnya ETA terawal, HPP terendah, kemudian ID untuk hasil stabil. Status ini sendiri tidak memberikan izin membeli.

## Siklus pemulihan

```mermaid
stateDiagram-v2
    [*] --> INVESTIGATING
    INVESTIGATING --> WAIT_OWNER: draf pesan atau rencana siap
    WAIT_OWNER --> LINK_READY: izin draf disimpan
    LINK_READY --> WAIT_REPLY: pemilik mengaktifkan tautan
    LINK_READY --> INVESTIGATING: draf berubah atau izin habis
    WAIT_REPLY --> INVESTIGATING: balasan atau batas waktu
    WAIT_OWNER --> READY: PO disetujui dan syarat lengkap
    READY --> ISSUED: pemeriksaan atomik lulus
    READY --> INVESTIGATING: bukti berubah
    WAIT_OWNER --> INVESTIGATING: ditolak atau usulan basi
    INVESTIGATING --> ESCALATED: buntu atau batas tercapai
    ESCALATED --> INVESTIGATING: bukti atau arahan baru
    ISSUED --> [*]
```

Satu kasus memakai satu permintaan klarifikasi aktif pada satu waktu dalam MVP. Simpan alasan menunggu, aktor berikutnya, waktu pengingat, dan ID permintaan. Pembeli yang menolak menutup opsi revisi tersebut. Jangan mengulang permintaan yang sama. Jika tidak ada alternatif, tampilkan eskalasi kepada pemilik. Setelah PO terbit, gangguan baru membuka kasus baru pada revisi aktif.

## Siapa boleh melakukan apa

| Aksi | Prasyarat server | Dampak |
| --- | --- | --- |
| Baca, bandingkan, simulasikan, simpan draf | Hak kasus dan sumber satu toko | Belum ada komitmen |
| Aktifkan tautan, termasuk permintaan hold atau pembatalan | Pemilik menyetujui penerima, teks, tujuan dan versi persis | Satu tautan terbatas siap dibagikan manual |
| Terima balasan dealer | Permintaan valid dan sesuai pihak | Bukti baru, periksa konflik. Pernyataan stok kosong tidak membatalkan PO |
| Setujui atau tolak perubahan janji | Pembeli terkait melihat perbedaan lengkap yang sama | Catat keputusan. Pemilik tidak dapat menyamar sebagai pembeli |
| Catat DP atau verifikasi pembatalan | Pemilik memeriksa bukti pembayaran atau konfirmasi dealer yang merujuk PO tepat | Catatan historis dengan aktor dan waktu |
| Otorisasi PO | Pemilik melihat rincian final, syarat lulus dan PO lama aman | Izin satu kali untuk rencana dan nominal tersebut |
| Terbitkan PO | Layanan transaksi memvalidasi semua syarat ulang | PO internal baru, revisi dan audit dalam satu transaksi |

## Penerapan di Convex

Simpan status bisnis pada dokumen kasus dan order. ID workflow dan ID event hanya menghubungkan langkah. `sendEvent` tidak memberikan persetujuan. Mutation penerbitan wajib membaca dokumen keputusan yang masih sah serta menghitung ulang semua batas menggunakan fungsi murni di `shared/domain/`. Simpan waktu sebagai epoch milidetik UTC dan konversi pada batas UI. Validasi integer aman untuk nilai rupiah dan pakai aritmetika `bigint` lokal saat perkalian berisiko melebihi rentang aman. Untuk JSON dan input model gunakan angka dalam rentang yang telah divalidasi.

Saat menunggu keputusan pemilik, gunakan satu gerbang WAIT_OWNER. Sesudah izin draf, siapkan gerbang balasan saat LINK_READY. Pertahankan ID gerbang balasan yang sama ketika tautan aktif dan status berubah menjadi WAIT_REPLY. Jika terjadi perubahan bukti yang relevan atau masa tunggu habis, cabut gerbang terdampak dan kirim sinyal untuk investigasi ulang. Lihat [kontrak fungsi dan transaksi](ARCHITECTURE.md).

## Invarian saat penerbitan

- Ikat persetujuan ke toko, order, jenis aksi, pihak, versi dasar, usulan, ringkasan isi yang tidak bisa diubah dan batas waktu. Simpan keputusan beserta waktunya. Bukti material baru menandai rencana lama usang. Untuk P0, minta ulang otorisasi PO saat revisi rencana berubah. Persetujuan pembeli hanya dapat dibawa jika versi janji dasar dan seluruh beda yang ia lihat persis sama dan masih berlaku.
- Pembelian pengganti hanya boleh berjalan bila PO lama tidak ada, drafnya sudah dibuang tanpa komitmen, atau pembatalannya dikonfirmasi dengan bukti. Status ISSUED, SENT, ACKNOWLEDGED, CANCEL_PENDING dan UNKNOWN semuanya memblokir pengganti. Status pengiriman tidak pasti memerlukan rekonsiliasi manual. Jika dealer sudah mengirim unit, eskalasi.
- Saat gagal, jangan mengganti revisi aktif, mengonsumsi hold atau mencatat pembayaran. Saat berhasil, simpan revisi baru dengan referensi ke versi sebelumnya termasuk bila hanya dealer yang berganti. Konsumsi hold dan otorisasi satu kali. Ekspor ulang membaca PO yang sama. Lihat [transaksi server](ARCHITECTURE.md).
