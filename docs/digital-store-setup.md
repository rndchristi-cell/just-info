# Digital Store — konfigurasi awal

Fitur ini dikembangkan bertahap melalui branch fitur. Jangan merge ke `main` sebelum seluruh pengujian selesai.

## 1. Terapkan migrasi D1

Di Cloudflare Dashboard → Workers & Pages → D1 → `just-info-store` → Console, jalankan isi file:

`migrations/0002_digital_products.sql`

Migrasi ini menambahkan tabel katalog produk digital. Tabel `orders`, `entitlements`, dan `download_logs` yang sudah dibuat sebelumnya tidak dihapus.\n\nSetelah itu jalankan isi `migrations/0003_product_covers.sql` untuk menambahkan kolom cover produk. Migrasi ini aman untuk produk lama karena nilai awal cover kosong.

## 2. Periksa binding Pages

Di Pages project `just-info` → Settings → Functions → Bindings:

- D1 database: variable name `DB`, database `just-info-store`
- R2 bucket: variable name `PRODUCTS_BUCKET`, bucket `just-info-products`

Pastikan binding tersedia untuk Production. Preview juga boleh ditambahkan untuk pengujian terpisah.

## 3. Tambahkan environment variables

Di Pages project → Settings → Environment variables, tambahkan untuk Production:

- `ACCESS_TEAM_DOMAIN`: domain team Cloudflare Access saja, contoh format `nama-team.cloudflareaccess.com` (tanpa `https://` dan tanpa slash).
- `ACCESS_API_AUD`: Application Audience (AUD) tag dari aplikasi Self-hosted `Just Info Store API`.
- `ADMIN_EMAIL`: alamat email yang diizinkan oleh policy Access admin.

Jangan menaruh token rahasia, PIN, atau kredensial di file repository. Jangan mengirim nilai AUD atau alamat email admin ke ruang publik. Setelah mengubah variables atau bindings, lakukan redeploy Pages.

## 4. Cloudflare Access

Aplikasi Self-hosted harus memakai hostname `yourinfo.my.id` dan cakupan path:

- Admin dashboard: `/admin-store/*`
- Admin API: `/api/store-admin/*`

Keduanya harus memiliki policy Allow untuk email admin yang sama dan metode One-time PIN. API juga memvalidasi JWT Access, issuer, audience API, masa berlaku, serta email sebelum menjalankan operasi admin.

## 5. Cara kerja

1. Unggah file digital melalui dashboard. File masuk ke bucket R2 privat dan tidak mendapat URL publik.
2. (Opsional) unggah cover produk: JPG, PNG, atau WebP, maksimal 2 MB, rasio 4:3, minimal 600 × 450 px (disarankan 1200 × 900 px). Cover disimpan di prefix `cover/` pada R2 dan ditampilkan melalui endpoint publik khusus gambar; file produk tetap privat.\n3. Buat produk dengan slug, judul, deskripsi, harga, dan konten baca opsional. Centang publikasi jika siap dijual.
3. Buat pesanan dan catat pembayaran QRIS secara manual.
4. Setelah pembayaran benar-benar diterima, tekan tombol konfirmasi untuk membuat link.
5. Kirim link yang muncul kepada pembeli melalui WhatsApp.

Link aktif selama 7 hari sejak aktivasi dan maksimal 3 unduhan. Membaca halaman tidak mengurangi kuota. Setiap aktivasi ulang membuat token baru dan membatalkan token sebelumnya. Perpanjangan menambah 7 hari. Pencabutan menonaktifkan akses.

## 6. Batasan saat ini

- Unggah melalui dashboard dibatasi 25 MB per file.
- Belum ada integrasi payment gateway.
- Belum ada fitur edit/hapus produk; produk baru dibuat melalui dashboard.
- Link akses adalah bearer link: siapa pun yang menerima link dapat menggunakannya sampai kedaluwarsa atau dicabut.
- Sebelum dipakai untuk penjualan sungguhan, lakukan pengujian pada akun admin, file R2, masa berlaku, kuota unduhan, dan pencabutan akses.
