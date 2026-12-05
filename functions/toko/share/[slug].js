function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

export async function onRequest({ request, env, params }) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", { status: 405 });
  }
  if (!env.DB) return new Response("Layanan toko belum tersedia.", { status: 503 });

  const slug = String(params.slug || "").trim();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    return new Response("Produk tidak ditemukan.", { status: 404 });
  }

  try {
    const row = await env.DB.prepare(
      "SELECT slug, name, description, cover_key FROM digital_products WHERE slug = ? AND published = 1 LIMIT 1"
    ).bind(slug).first();

    if (!row) return new Response("Produk tidak ditemukan atau belum tersedia.", { status: 404 });

    const origin = new URL(request.url).origin;
    const productUrl = new URL("/toko/produk/?slug=" + encodeURIComponent(slug), origin).href;
    const coverKey = String(row.cover_key || "");
    const filename = coverKey.startsWith("cover/") ? coverKey.slice(6) : "";
    const validCover = /^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(filename);
    const imageUrl = validCover
      ? new URL("/api/store-cover/" + filename, origin).href
      : new URL("/images/just-info-og.jpg", origin).href;
    const title = escapeHtml(row.name + " | Just Info Store");
    const description = escapeHtml(row.description || "Lihat produk digital dari Just Info.");
    const safeProductUrl = escapeHtml(productUrl);
    const safeImageUrl = escapeHtml(imageUrl);

    const html = `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${safeProductUrl}">
<meta property="og:type" content="product">
<meta property="og:site_name" content="Just Info Store">
<meta property="og:url" content="${safeProductUrl}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:image" content="${safeImageUrl}">
<meta property="og:image:secure_url" content="${safeImageUrl}">
<meta property="og:image:alt" content="${title}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${description}">
<meta name="twitter:image" content="${safeImageUrl}">
<meta http-equiv="refresh" content="0;url=${safeProductUrl}">
</head>
<body>
<p>Membuka halaman produk… <a href="${safeProductUrl}">Lanjutkan ke produk</a></p>
<script>window.location.replace(${JSON.stringify(productUrl)});</script>
</body>
</html>`;

    return new Response(request.method === "HEAD" ? null : html, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=60, s-maxage=60",
        "x-content-type-options": "nosniff"
      }
    });
  } catch {
    return new Response("Toko sedang mengalami gangguan. Silakan coba lagi.", { status: 500 });
  }
}
