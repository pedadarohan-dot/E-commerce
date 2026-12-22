CREATE TABLE carts (
  user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
  lines jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(lines)='object'),
  constraints_json jsonb NOT NULL DEFAULT '{}',
  approved_budget integer
);
CREATE TABLE cart_requests (
  user_id uuid REFERENCES carts ON DELETE CASCADE,
  request_id text,
  operation jsonb NOT NULL,
  result jsonb NOT NULL,
  PRIMARY KEY(user_id,request_id)
);
