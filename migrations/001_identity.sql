CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE,
  password_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  demo_expires_at timestamptz,
  CHECK ((demo_expires_at IS NULL AND email IS NOT NULL AND password_hash IS NOT NULL)
      OR (demo_expires_at IS NOT NULL AND email IS NULL AND password_hash IS NULL))
);
CREATE INDEX demo_expiry ON users(demo_expires_at) WHERE demo_expires_at IS NOT NULL;

CREATE TABLE profiles (
  user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  city text NOT NULL CHECK (city IN ('Bengaluru','Delhi','Mumbai','Chennai','Pune','Hyderabad')),
  address text NOT NULL DEFAULT '',
  diet text NOT NULL CHECK (diet IN ('veg','jain','eggetarian','nonveg')),
  allergens text[] NOT NULL DEFAULT '{}',
  budget_paise integer NOT NULL CHECK (budget_paise BETWEEN 1 AND 100000000),
  revision integer NOT NULL DEFAULT 1
);

CREATE TABLE credentials (
  digest bytea PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('session','bearer')),
  expires_at timestamptz NOT NULL
);
CREATE INDEX credential_expiry ON credentials(expires_at);
CREATE INDEX credential_owner ON credentials(user_id);
