const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});

const slugIsValid = (value) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
const galleryKeyIsValid = (value) => /^gallery\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(String(value || ""));
function cleanGalleryKeys(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((key) => String(key || "").trim()).filter(galleryKeyIsValid))];
}

function makeToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function hashToken(token) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function requireAdmin(request, env) {
  const configuredTeam = String(env.ACCESS_TEAM_DOMAIN || "").trim().replace(/\/+$/, "");
  const issuer = configuredTeam.startsWith("https://") ? configuredTeam : configuredTeam ? "https://" + configuredTeam : "";
  const audience = String(env.ACCESS_API_AUD || "").trim();
  const allowedEmail = String(env.ADMIN_EMAIL || "").trim().toLowerCase();
  if (!issuer || !audience || !allowedEmail) return false;
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const decode = (part) => {
    const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(normalized + "=".repeat((4 - normalized.length % 4) % 4)));
  };
  try {
    const header = decode(parts[0]);
    const claims = decode(parts[1]);
    const now = Math.floor(Date.now() / 1000);
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (header.alg !== "RS256" || !header.kid || claims.iss !== issuer ||
        !audiences.includes(audience) || !claims.exp || claims.exp <= now ||
        (claims.nbf && claims.nbf > now) ||
        String(claims.email || "").toLowerCase() !== allowedEmail) return false;

    const response = await fetch(issuer + "/cdn-cgi/access/certs");
    if (!response.ok) return false;
    const certs = await response.json();
    const jwk = (certs.keys || []).find((key) => key.kid === header.kid && key.kty === "RSA" && key.alg === "RS256");
    if (!jwk) return false;
    const publicKey = await crypto.subtle.importKey(
      "jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]
    );
    const signaturePart = parts[2].replace(/-/g, "+").replace(/_/g, "/");
    const signature = Uint8Array.from(atob(signaturePart + "=".repeat((4 - signaturePart.length % 4) % 4)), (c) => c.charCodeAt(0));
    return await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5", publicKey, signature, new TextEncoder().encode(parts[0] + "." + parts[1])
    );
  } catch {
    return false;
  }
}

async function readBody(request) {
  try { return await request.json(); } catch { return null; }
}

export async function onRequest(context) {
  const { request, env, params } = context;
  if (!await requireAdmin(request, env)) return json({ error: "Akses admin ditolak. Pastikan Cloudflare Access API dan pengaturan AUD sudah benar." }, 401);
  if (!env.DB) return json({ error: "Database binding DB belum tersedia." }, 500);

  const rawPath = Array.isArray(params.path) ? params.path.join("/") : String(params.path || "");
  const path = rawPath.split("/").filter(Boolean);
  const method = request.method;
  const now = Math.floor(Date.now() / 1000);

  try {

    if (path.length === 1 && path[0] === "cover-files" && method === "POST") {
      if (!env.PRODUCTS_BUCKET) return json({ error: "R2 binding PRODUCTS_BUCKET belum tersedia." }, 500);
      const form = await request.formData();
      const file = form.get("file");
      if (!(file instanceof File) || !file.size) return json({ error: "Pilih gambar cover terlebih dahulu." }, 400);
      if (file.size > 2 * 1024 * 1024) return json({ error: "Ukuran gambar cover maksimal 2 MB." }, 413);
      const extensions = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
      const extension = extensions[file.type];
      if (!extension) return json({ error: "Format cover harus JPG, PNG, atau WebP." }, 400);
      const filename = crypto.randomUUID() + "." + extension;
      const key = "cover/" + filename;
      await env.PRODUCTS_BUCKET.put(key, file.stream(), {
        httpMetadata: { contentType: file.type },
        customMetadata: { purpose: "public-product-cover" }
      });
      return json({ ok: true, cover_key: key, cover_url: "/api/store-cover/" + filename });
    }

    if (path.length === 1 && path[0] === "gallery-files" && method === "POST") {
      if (!env.PRODUCTS_BUCKET) return json({ error: "R2 binding PRODUCTS_BUCKET belum tersedia." }, 500);
      const form = await request.formData();
      const file = form.get("file");
      if (!(file instanceof File) || !file.size) return json({ error: "Pilih gambar tambahan terlebih dahulu." }, 400);
      if (file.size > 2 * 1024 * 1024) return json({ error: "Ukuran setiap gambar maksimal 2 MB." }, 413);
      const extensions = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
      const extension = extensions[file.type];
      if (!extension) return json({ error: "Format gambar harus JPG, PNG, atau WebP." }, 400);
      const filename = crypto.randomUUID() + "." + extension;
      const key = "gallery/" + filename;
      await env.PRODUCTS_BUCKET.put(key, file.stream(), {
        httpMetadata: { contentType: file.type },
        customMetadata: { purpose: "public-product-gallery" }
      });
      return json({ ok: true, image_key: key, image_url: "/api/store-gallery/" + filename });
    }

    if (path.length === 1 && path[0] === "files" && method === "POST") {
      if (!env.PRODUCTS_BUCKET) return json({ error: "R2 binding PRODUCTS_BUCKET belum tersedia." }, 500);
      const form = await request.formData();
      const file = form.get("file");
      if (!(file instanceof File) || !file.size) return json({ error: "Pilih file yang akan diunggah." }, 400);
      if (file.size > 25 * 1024 * 1024) return json({ error: "Ukuran file maksimal 25 MB." }, 413);
      const original = file.name.split(/[\\/]/).pop().replace(/[^a-zA-Z0-9._-]/g, "-").slice(-100) || "produk.bin";
      const key = "produk/" + crypto.randomUUID() + "/" + original;
      await env.PRODUCTS_BUCKET.put(key, file.stream(), {
        httpMetadata: { contentType: file.type || "application/octet-stream" },
        customMetadata: { originalName: original }
      });
      return json({ ok: true, r2_key: key, filename: original });
    }

    if (path.length === 2 && path[0] === "products" && method === "DELETE") {
      const slug = String(path[1] || "");
      if (!slugIsValid(slug)) return json({ error: "Slug produk tidak valid." }, 400);
      const product = await env.DB.prepare(
        "SELECT slug, r2_key, cover_key FROM digital_products WHERE slug = ?"
      ).bind(slug).first();
      if (!product) return json({ error: "Produk tidak ditemukan." }, 404);

      const galleryRows = await env.DB.prepare(
        "SELECT image_key FROM digital_product_images WHERE product_slug = ?"
      ).bind(slug).all();

      const result = await env.DB.prepare(
        "DELETE FROM digital_products WHERE slug = ? AND NOT EXISTS (SELECT 1 FROM orders WHERE product_slug = ?)"
      ).bind(slug, slug).run();
      if (!result.meta.changes) {
        const order = await env.DB.prepare(
          "SELECT id FROM orders WHERE product_slug = ? LIMIT 1"
        ).bind(slug).first();
        if (order) return json({ error: "Produk sudah memiliki riwayat pesanan. Ubah menjadi Draft jika ingin menyembunyikannya; riwayat transaksi harus tetap aman." }, 409);
        return json({ error: "Produk tidak dapat dihapus. Muat ulang daftar lalu coba lagi." }, 409);
      }

      if (env.PRODUCTS_BUCKET) {
        const keys = [product.r2_key, product.cover_key, ...(galleryRows.results || []).map((row) => row.image_key)].filter(Boolean);
        for (const key of keys) {
          const used = await env.DB.prepare(
            "SELECT slug FROM digital_products WHERE r2_key = ? OR cover_key = ? LIMIT 1"
          ).bind(key, key).first();
          if (!used) {
            try { await env.PRODUCTS_BUCKET.delete(key); } catch { /* Database deletion remains successful. */ }
          }
        }
      }
      return json({ ok: true });
    }

    if (path.length === 2 && path[0] === "products" && method === "PUT") {
      const slug = String(path[1] || "");
      if (!slugIsValid(slug)) return json({ error: "Slug produk tidak valid." }, 400);
      const body = await readBody(request);
      if (!body || !String(body.name || "").trim()) {
        return json({ error: "Nama produk wajib diisi." }, 400);
      }
      const existing = await env.DB.prepare(
        "SELECT r2_key FROM digital_products WHERE slug = ?"
      ).bind(slug).first();
      if (!existing) return json({ error: "Produk tidak ditemukan." }, 404);
      const r2Key = String(body.r2_key || existing.r2_key || "").trim();
      if (!r2Key) return json({ error: "Produk ini belum memiliki file R2. Unggah file produk terlebih dahulu." }, 400);
      const price = Number(body.price);
      if (!Number.isSafeInteger(price) || price < 0) return json({ error: "Harga harus berupa angka bulat nol atau lebih." }, 400);
      const result = await env.DB.prepare(
        "UPDATE digital_products SET name = ?, description = ?, content_text = ?, cover_key = ?, r2_key = ?, price = ?, published = ?, updated_at = ? WHERE slug = ?"
      ).bind(
        String(body.name).trim(), String(body.description || "").trim(),
        String(body.content_text || "").trim(), String(body.cover_key || "").trim(),
        r2Key, price, body.published ? 1 : 0, now, slug
      ).run();
      if (!result.meta.changes) return json({ error: "Produk tidak ditemukan." }, 404);
      if (Array.isArray(body.gallery_keys)) {
        const galleryKeys = cleanGalleryKeys(body.gallery_keys);
        if (body.gallery_keys.length > 4 || galleryKeys.length !== body.gallery_keys.length) {
          return json({ error: "Maksimal 4 gambar tambahan dengan format yang valid." }, 400);
        }
        const oldRows = await env.DB.prepare(
          "SELECT image_key FROM digital_product_images WHERE product_slug = ?"
        ).bind(slug).all();
        await env.DB.prepare("DELETE FROM digital_product_images WHERE product_slug = ?").bind(slug).run();
        if (galleryKeys.length) {
          await env.DB.batch(galleryKeys.map((key, index) => env.DB.prepare(
            "INSERT INTO digital_product_images (product_slug, image_key, sort_order, created_at) VALUES (?, ?, ?, ?)"
          ).bind(slug, key, index, now)));
        }
        if (env.PRODUCTS_BUCKET) {
          for (const row of oldRows.results || []) {
            if (!galleryKeys.includes(row.image_key)) {
              const used = await env.DB.prepare("SELECT id FROM digital_product_images WHERE image_key = ? LIMIT 1").bind(row.image_key).first();
              if (!used) { try { await env.PRODUCTS_BUCKET.delete(row.image_key); } catch {} }
            }
          }
        }
      }
      return json({ ok: true });
    }

    if (path.length === 1 && path[0] === "products" && method === "GET") {
      const result = await env.DB.prepare(
        "SELECT slug, name, description, content_text, cover_key, r2_key, price, published, created_at, updated_at FROM digital_products ORDER BY created_at DESC"
      ).all();
      const gallery = await env.DB.prepare(
        "SELECT product_slug, image_key FROM digital_product_images ORDER BY sort_order, id"
      ).all();
      const bySlug = new Map();
      for (const row of gallery.results || []) {
        if (!bySlug.has(row.product_slug)) bySlug.set(row.product_slug, []);
        bySlug.get(row.product_slug).push(row.image_key);
      }
      return json({ products: (result.results || []).map((product) => ({
        ...product, gallery_keys: bySlug.get(product.slug) || []
      })) });
    }

    if (path.length === 1 && path[0] === "products" && method === "POST") {
      const body = await readBody(request);
      if (!body || !slugIsValid(String(body.slug || "")) || !String(body.name || "").trim() ||
          !String(body.r2_key || "").trim()) {
        return json({ error: "Slug, nama produk, dan R2 object key wajib diisi. Slug gunakan huruf kecil, angka, dan tanda hubung." }, 400);
      }
      const price = Number(body.price);
      if (!Number.isSafeInteger(price) || price < 0) return json({ error: "Harga harus berupa angka bulat nol atau lebih." }, 400);
      const galleryKeys = cleanGalleryKeys(body.gallery_keys);
      if ((Array.isArray(body.gallery_keys) && body.gallery_keys.length > 4) ||
          (Array.isArray(body.gallery_keys) && galleryKeys.length !== body.gallery_keys.length)) {
        return json({ error: "Maksimal 4 gambar tambahan dengan format yang valid." }, 400);
      }
      await env.DB.prepare(
        "INSERT INTO digital_products (slug, name, description, content_text, cover_key, r2_key, price, published, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).bind(
        String(body.slug), String(body.name).trim(), String(body.description || "").trim(),
        String(body.content_text || "").trim(), String(body.cover_key || "").trim(), String(body.r2_key).trim(), price,
        body.published ? 1 : 0, now, now
      ).run();
      if (galleryKeys.length) {
        await env.DB.batch(galleryKeys.map((key, index) => env.DB.prepare(
          "INSERT INTO digital_product_images (product_slug, image_key, sort_order, created_at) VALUES (?, ?, ?, ?)"
        ).bind(String(body.slug), key, index, now)));
      }
      return json({ ok: true });
    }

    if (path.length === 1 && path[0] === "orders" && method === "GET") {
      const result = await env.DB.prepare(
        `SELECT o.id, o.product_slug, o.buyer_name, o.buyer_whatsapp, o.amount,
          o.payment_status, o.created_at, e.id AS entitlement_id, e.status AS access_status,
          e.activated_at, e.expires_at, e.download_limit, e.download_count
         FROM orders o LEFT JOIN entitlements e ON e.order_id = o.id
         ORDER BY o.id DESC LIMIT 100`
      ).all();
      return json({ orders: result.results || [] });
    }

    if (path.length === 1 && path[0] === "orders" && method === "POST") {
      const body = await readBody(request);
      if (!body || !slugIsValid(String(body.product_slug || "")) || !String(body.buyer_name || "").trim()) {
        return json({ error: "Produk dan nama pembeli wajib diisi." }, 400);
      }
      const product = await env.DB.prepare(
        "SELECT slug, price FROM digital_products WHERE slug = ? AND published = 1"
      ).bind(String(body.product_slug)).first();
      if (!product) return json({ error: "Produk tidak ditemukan atau belum dipublikasikan." }, 404);
      const amount = body.amount === undefined || body.amount === "" ? product.price : Number(body.amount);
      if (!Number.isSafeInteger(amount) || amount < 0) return json({ error: "Nominal tidak valid." }, 400);
      const result = await env.DB.prepare(
        "INSERT INTO orders (product_slug, buyer_name, buyer_whatsapp, amount, payment_status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)"
      ).bind(
        product.slug, String(body.buyer_name).trim(), String(body.buyer_whatsapp || "").trim(),
        amount, now
      ).run();
      return json({ ok: true, order_id: result.meta.last_row_id }, 201);
    }

    if (path.length === 3 && path[0] === "orders" && path[2] === "activate" && method === "POST") {
      const orderId = Number(path[1]);
      if (!Number.isSafeInteger(orderId) || orderId < 1) return json({ error: "ID pesanan tidak valid." }, 400);
      const order = await env.DB.prepare("SELECT id, payment_status FROM orders WHERE id = ?").bind(orderId).first();
      if (!order) return json({ error: "Pesanan tidak ditemukan." }, 404);
      const token = makeToken();
      const tokenHash = await hashToken(token);
      const expiresAt = now + 7 * 24 * 60 * 60;
      await env.DB.batch([
        env.DB.prepare("UPDATE orders SET payment_status = 'paid' WHERE id = ?").bind(orderId),
        env.DB.prepare(
          `INSERT INTO entitlements (order_id, token_hash, status, activated_at, expires_at, download_limit, download_count)
           VALUES (?, ?, 'active', ?, ?, 3, 0)
           ON CONFLICT(order_id) DO UPDATE SET token_hash = excluded.token_hash,
             status = 'active', activated_at = excluded.activated_at,
             expires_at = excluded.expires_at, download_limit = 3, download_count = 0`
        ).bind(orderId, tokenHash, now, expiresAt)
      ]);
      return json({
        ok: true,
        access_url: new URL(`/akses/${token}`, request.url).toString(),
        expires_at: expiresAt,
        note: "Simpan link ini sekarang. Token hanya ditampilkan satu kali. Aktivasi ulang akan mengganti link lama."
      });
    }

    if (path.length === 3 && path[0] === "entitlements" && path[2] === "revoke" && method === "POST") {
      const id = Number(path[1]);
      if (!Number.isSafeInteger(id) || id < 1) return json({ error: "ID akses tidak valid." }, 400);
      const result = await env.DB.prepare("UPDATE entitlements SET status = 'revoked' WHERE id = ?").bind(id).run();
      if (!result.meta.changes) return json({ error: "Akses tidak ditemukan." }, 404);
      return json({ ok: true });
    }

    if (path.length === 3 && path[0] === "entitlements" && path[2] === "extend" && method === "POST") {
      const id = Number(path[1]);
      const body = await readBody(request);
      const days = Number(body?.days ?? 7);
      if (!Number.isSafeInteger(id) || id < 1 || !Number.isSafeInteger(days) || days < 1 || days > 90) {
        return json({ error: "ID atau jumlah hari tidak valid (1–90 hari)." }, 400);
      }
      const result = await env.DB.prepare(
        "UPDATE entitlements SET expires_at = MAX(expires_at, ?) + ? WHERE id = ? AND status = 'active' AND download_count < download_limit"
      ).bind(now, days * 86400, id).run();
      if (!result.meta.changes) {
        const entitlement = await env.DB.prepare(
          "SELECT status, download_count, download_limit FROM entitlements WHERE id = ?"
        ).bind(id).first();
        if (!entitlement) return json({ error: "Akses tidak ditemukan." }, 404);
        if (entitlement.status !== "active") {
          return json({ error: "Akses sudah dicabut. Gunakan Reissue jika ingin memberikan akses baru." }, 409);
        }
        if (Number(entitlement.download_count) >= Number(entitlement.download_limit)) {
          return json({ error: "Kuota unduhan sudah habis. Gunakan Reissue untuk memberikan kuota baru." }, 409);
        }
        return json({ error: "Akses tidak dapat diperpanjang." }, 409);
      }
      return json({ ok: true });
    }

    return json({ error: "Endpoint tidak ditemukan." }, 404);
  } catch (error) {
    if (String(error).includes("UNIQUE constraint failed")) {
      return json({ error: "Slug produk tersebut sudah digunakan." }, 409);
    }
    return json({ error: "Terjadi kesalahan server." }, 500);
  }
}
