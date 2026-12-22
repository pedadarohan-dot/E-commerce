CREATE TABLE previews (
  digest bytea PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  cart_version integer NOT NULL,
  profile_revision integer NOT NULL,
  snapshot jsonb NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT now()+interval '5 minutes',
  nonce bytea,
  challenged_at timestamptz,
  consumed_at timestamptz,
  UNIQUE(user_id,digest)
);
CREATE INDEX preview_expiry ON previews(expires_at);
CREATE TABLE orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  preview_digest bytea NOT NULL UNIQUE,
  FOREIGN KEY (user_id,preview_digest) REFERENCES previews(user_id,digest),
  snapshot jsonb NOT NULL,
  demo boolean NOT NULL,
  status text NOT NULL DEFAULT 'PLACED' CHECK(status IN ('PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED','CANCELLED')),
  placed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  due_at timestamptz DEFAULT clock_timestamp()+interval '15 seconds'
);
CREATE INDEX order_owner ON orders(user_id,placed_at);
CREATE INDEX order_due ON orders(due_at) WHERE due_at IS NOT NULL;
CREATE TABLE order_events (
  sequence bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES orders ON DELETE CASCADE,
  status text NOT NULL,
  occurred_at timestamptz NOT NULL,
  UNIQUE(order_id,status)
);
