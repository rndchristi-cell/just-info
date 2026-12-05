CREATE TABLE IF NOT EXISTS digital_product_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_slug TEXT NOT NULL,
  image_key TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (product_slug) REFERENCES digital_products(slug) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_digital_product_images_product
  ON digital_product_images(product_slug, sort_order);
