CREATE TABLE group_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  invite_digest bytea UNIQUE NOT NULL,
  city text NOT NULL,
  restaurant_id text NOT NULL REFERENCES restaurants(id),
  budget_paise integer NOT NULL CHECK (budget_paise BETWEEN 1 AND 100000000),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '12 hours',
  closed boolean NOT NULL DEFAULT false
);
CREATE INDEX group_orders_owner ON group_orders(owner_id);
CREATE TABLE group_lines (
  group_id uuid NOT NULL REFERENCES group_orders(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  dish_id text NOT NULL REFERENCES dishes(id),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 10),
  diet text NOT NULL CHECK (diet IN ('veg','jain','eggetarian','nonveg')),
  allergens text[] NOT NULL,
  PRIMARY KEY(group_id,request_id)
);
