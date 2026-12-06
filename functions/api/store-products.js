const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "public, max-age=60, s-maxage=60",
    "x-content-type-options": "nosniff"
  }
});

function publicProduct(row, gallery = []) {
  const coverKey = String(row.cover_key || "");
  const coverFilename = coverKey.startsWith("cover/") ? coverKey.slice(6) : "";
  const coverUrl = /^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(coverFilename)
    ? "/api/store-cover/" + coverFilename
    : "";

  const preview = String(row.preview || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 420);

  return {
    slug: row.slug,
    name: row.name,
    description: row.description || "",
    preview,
    price: Number(row.price) || 0,
    cover_url: coverUrl,
    category: row.category_id ? {
      id: Number(row.category_id),
      name: row.category_name || "",
      slug: row.category_slug || ""
    } : null,
    gallery: gallery.map((key) => {
      const filename = String(key || "").startsWith("gallery/") ? String(key).slice(8) : "";
      return /^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(filename)
        ? "/api/store-gallery/" + filename : "";
    }).filter(Boolean)
  };
}

export async function onRequest({ request, env }) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return json({ error: "Method Not Allowed" }, 405);
  }
  if (!env.DB) return json({ error: "Layanan katalog belum tersedia." }, 503);

  try {
    const url = new URL(request.url);
    const slug = String(url.searchParams.get("slug") || "").trim();
    const categorySlug = String(url.searchParams.get("category") || "").trim();

    if (categorySlug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(categorySlug)) {
      return json({ error: "Kategori tidak ditemukan." }, 404);
    }

    if (slug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      return json({ error: "Produk tidak ditemukan." }, 404);
    }

    if (slug) {
      const row = await env.DB.prepare(
        "SELECT p.slug, p.name, p.description, substr(p.content_text, 1, 420) AS preview, p.cover_key, p.price, c.id AS category_id, c.name AS category_name, c.slug AS category_slug FROM digital_products p LEFT JOIN product_categories c ON c.id = p.category_id WHERE p.slug = ? AND p.published = 1 LIMIT 1"
      ).bind(slug).first();
      if (!row) return json({ error: "Produk tidak ditemukan atau belum tersedia." }, 404);
      const gallery = await env.DB.prepare(
        "SELECT image_key FROM digital_product_images WHERE product_slug = ? ORDER BY sort_order, id"
      ).bind(slug).all();
      return json({ product: publicProduct(row, (gallery.results || []).map((item) => item.image_key)) });
    }

    const result = await env.DB.prepare(
      "SELECT p.slug, p.name, p.description, substr(p.content_text, 1, 420) AS preview, p.cover_key, p.price, c.id AS category_id, c.name AS category_name, c.slug AS category_slug FROM digital_products p LEFT JOIN product_categories c ON c.id = p.category_id WHERE p.published = 1 AND (? = '' OR c.slug = ?) ORDER BY p.created_at DESC"
    ).bind(categorySlug, categorySlug).all();

    const categories = await env.DB.prepare(
      "SELECT c.id, c.name, c.slug FROM product_categories c WHERE EXISTS (SELECT 1 FROM digital_products p WHERE p.category_id = c.id AND p.published = 1) ORDER BY c.name COLLATE NOCASE"
    ).all();

    return json({
      products: (result.results || []).map((row) => publicProduct(row)),
      categories: categories.results || []
    });
  } catch {
    return json({ error: "Katalog sedang mengalami gangguan. Silakan coba lagi." }, 500);
  }
}
