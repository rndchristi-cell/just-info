-- Add one primary category for each digital product.
CREATE TABLE IF NOT EXISTS product_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  slug TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Keep existing products available under a default category.
INSERT INTO product_categories (name, slug, created_at, updated_at)
VALUES ('Lainnya', 'lainnya', unixepoch(), unixepoch())
ON CONFLICT(slug) DO NOTHING;

ALTER TABLE digital_products
ADD COLUMN category_id INTEGER REFERENCES product_categories(id) ON DELETE RESTRICT;

UPDATE digital_products
SET category_id = (
  SELECT id FROM product_categories WHERE slug = 'lainnya' LIMIT 1
)
WHERE category_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_digital_products_category
ON digital_products(category_id);
