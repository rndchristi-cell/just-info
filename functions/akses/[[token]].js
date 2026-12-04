const html = (title, body, status = 200) => new Response(
  `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${title} — Just Info</title><style>body{font:16px system-ui,sans-serif;background:#f4f6f8;color:#20242a;margin:0;padding:24px}.card{max-width:720px;margin:7vh auto;background:white;border:1px solid #e2e6eb;border-radius:16px;padding:24px;box-shadow:0 8px 28px #172b4d12}h1{font-size:24px}p{line-height:1.65;color:#4e5965}.content{white-space:pre-wrap;overflow-wrap:anywhere;background:#f7f8fa;padding:16px;border-radius:10px}a.button{display:inline-block;background:#1769aa;color:white;text-decoration:none;padding:12px 16px;border-radius:8px;font-weight:650;margin-top:12px}.muted{font-size:13px;color:#697580}</style></head><body><main class="card"><h1>${title}</h1>${body}</main></body></html>`,
  { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store, private" } }
);

async function hashToken(token) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

export async function onRequest({ request, env, params }) {
  const token = String(params.token || "");
  if (!/^[A-Za-z0-9_-]{40,50}$/.test(token)) {
    return html("Link tidak valid", "<p>Periksa kembali link akses yang kamu terima.</p>", 404);
  }
  if (!env.DB) return html("Layanan belum siap", "<p>Silakan hubungi penjual.</p>", 503);
  const tokenHash = await hashToken(token);
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare(
    `SELECT e.status, e.expires_at, e.download_limit, e.download_count,
      p.name, p.description, p.content_text
     FROM entitlements e
     JOIN orders o ON o.id = e.order_id
     JOIN digital_products p ON p.slug = o.product_slug
     WHERE e.token_hash = ? LIMIT 1`
  ).bind(tokenHash).first();

  if (!row || row.status !== "active" || Number(row.expires_at) <= now) {
    return html("Akses tidak tersedia", "<p>Link ini tidak valid, sudah dicabut, atau masa aksesnya telah berakhir. Hubungi penjual jika membutuhkan bantuan.</p>", 403);
  }
  const remaining = Math.max(0, Number(row.download_limit) - Number(row.download_count));
  const body = `<p>${escapeHtml(row.description)}</p>
    <p class="muted">Masa akses sampai ${new Date(Number(row.expires_at) * 1000).toLocaleString("id-ID")}.</p>
    ${row.content_text ? `<section class="content">${escapeHtml(row.content_text)}</section>` : ""}
    <p>Unduhan tersisa: <strong>${remaining} dari ${Number(row.download_limit)}</strong>. Membaca halaman ini tidak mengurangi kuota unduhan.</p>
    ${remaining > 0 ? '<a class="button" href="/api/download/' + encodeURIComponent(token) + '">Unduh produk</a>' : '<p>Kuota unduhan sudah habis.</p>'}
    <p class="muted">Jangan bagikan link ini kepada orang lain. Siapa pun yang memiliki link dapat menggunakannya sampai masa akses berakhir.</p>`;
  return html(escapeHtml(row.name), body);
}
