ALTER TABLE profiles ADD COLUMN latitude double precision,
  ADD COLUMN longitude double precision,
  ADD CHECK ((latitude IS NULL) = (longitude IS NULL)),
  ADD CHECK (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180);
CREATE INDEX restaurants_city ON restaurants(city);
