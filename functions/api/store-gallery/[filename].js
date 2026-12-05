const TYPES = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

export async function onRequest({ params, env }) {
  if (!env.PRODUCTS_BUCKET) return new Response("Not Found", { status: 404 });
  const filename = String(params.filename || "");
  const match = /^([0-9a-f-]{36})\.(jpg|png|webp)$/.exec(filename);
  if (!match) return new Response("Not Found", { status: 404 });

  const object = await env.PRODUCTS_BUCKET.get("gallery/" + filename);
  if (!object) return new Response("Not Found", { status: 404 });

  return new Response(object.body, {
    headers: {
      "content-type": TYPES[match[2]],
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff"
    }
  });
}
