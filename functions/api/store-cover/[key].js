export async function onRequest({ request, env, params }) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  if (!env.PRODUCTS_BUCKET) return new Response("Not Found", { status: 404 });
  const filename = String(params.key || "");
  if (!/^[0-9a-f-]{36}\\.(jpg|png|webp)$/.test(filename)) return new Response("Not Found", { status: 404 });
  const object = await env.PRODUCTS_BUCKET.get("cover/" + filename);
  if (!object) return new Response("Not Found", { status: 404 });
  const type = object.httpMetadata?.contentType || "application/octet-stream";
  if (!["image/jpeg", "image/png", "image/webp"].includes(type)) return new Response("Not Found", { status: 404 });
  const headers = new Headers({
    "content-type": type,
    "cache-control": "public, max-age=86400, immutable",
    "x-content-type-options": "nosniff"
  });
  if (request.method === "HEAD") return new Response(null, { headers });
  return new Response(object.body, { headers });
}
