-- Add a permanent, human-readable order number.
-- Existing orders are backfilled using Indonesia Western Time (UTC+7).
ALTER TABLE orders ADD COLUMN order_number TEXT;

UPDATE orders
SET order_number =
  'JIS-' ||
  strftime('%Y%m%d', created_at, 'unixepoch', '+7 hours') ||
  '-' ||
  printf('%04d', id)
WHERE order_number IS NULL OR order_number = '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_order_number
  ON orders(order_number);
