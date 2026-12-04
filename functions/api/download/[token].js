const fail = (message, status) => new Response(message, {
  status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }
});
async function hashToken(token) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
export async function onRequest({ request, env, params }) {
  if (request.method !== "GET") return fail("Method not allowed.", 405);
  if (!env.DB || !env.PRODUCTS_BUCKET) return fail("Layanan unduhan belum siap.", 503);
  const token = String(params.token || "");
  if (!/^[A-Za-z0-9_-]{40,50}$/.test(token)) return fail("Link tidak valid.", 404);
  const tokenHash = await hashToken(token);
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare(
    `SELECT e.id, e.download_limit, e.download_count, p.r2_key, p.name
     FROM entitlements e JOIN orders o ON o.id=e.order_id
     JOIN digital_products p ON p.slug=o.product_slug
     WHERE e.token_hash=? AND e.status='active' AND e.expires_at>? LIMIT 1`
  ).bind(tokenHash, now).first();
  if (!row) return fail("Akses tidak valid atau sudah berakhir.", 403);

  // Conditional increment is atomic at the database row: concurrent requests cannot exceed the limit.
  const updated = await env.DB.prepare(
    "UPDATE entitlements SET download_count = download_count + 1 WHERE id = ? AND status = 'active' AND expires_at > ? AND download_count < download_limit"
  ).bind(row.id, now).run();
  if (!updated.meta.changes) return fail("Kuota unduhan habis atau akses sudah berakhir.", 403);

  const object = await env.PRODUCTS_BUCKET.get(row.r2_key);
  if (!object) {
    await env.DB.prepare("UPDATE entitlements SET download_count = MAX(download_count - 1, 0) WHERE id = ?").bind(row.id).run();
    return fail("File produk belum tersedia. Hubungi penjual.", 404);
  }
  await env.DB.prepare("INSERT INTO download_logs (entitlement_id, downloaded_at) VALUES (?, ?)").bind(row.id, now).run();
  const safeName = String(row.r2_key).split("/").pop().replace(/[\r\n"]/g, "_") || "produk-digital";
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("content-type", object.httpMetadata?.contentType || "application/octet-stream");
  headers.set("content-disposition", 'attachment; filename="' + safeName + '"');
  headers.set("cache-control", "private, no-store");
  headers.set("content-length", String(object.size));
  return new Response(object.body, { headers });
}
