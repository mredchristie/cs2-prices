-- 001_init.sql
-- Runs automatically on first `docker compose up` via docker-entrypoint-initdb.d

CREATE TYPE exterior_enum AS ENUM (
  'Factory New',
  'Minimal Wear',
  'Field-Tested',
  'Well-Worn',
  'Battle-Scarred'
);

-- Canonical skin catalogue (populated by seed script)
CREATE TABLE skins (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  market_hash_name TEXT UNIQUE NOT NULL,
  weapon_type      TEXT,
  skin_name        TEXT,
  exterior         exterior_enum,
  rarity           TEXT,
  image_url        TEXT,
  stattrak         BOOLEAN NOT NULL DEFAULT false,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Marketplace registry
CREATE TABLE marketplaces (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug             TEXT UNIQUE NOT NULL,
  display_name     TEXT NOT NULL,
  base_url         TEXT NOT NULL,
  poll_interval_sec INTEGER NOT NULL DEFAULT 600,
  has_float        BOOLEAN NOT NULL DEFAULT false,
  is_active        BOOLEAN NOT NULL DEFAULT true
);

-- Seed known marketplaces
INSERT INTO marketplaces (slug, display_name, base_url, has_float) VALUES
  ('skinport',   'Skinport',  'https://skinport.com',  false),
  ('csfloat',    'CSFloat',   'https://csfloat.com',   true),
  ('waxpeer',    'Waxpeer',   'https://waxpeer.com',   false),
  ('dmarket',    'DMarket',   'https://dmarket.com',   true),
  ('csmoney',    'CS.Money',  'https://cs.money',      true),
  ('skinsmonkey','SkinsMonkey','https://skinsmonkey.com', false),
  ('steam',      'Steam',     'https://steamcommunity.com/market', false),
  ('buff163',    'Buff163',   'https://buff.163.com',  false);

-- Current listings (one row per skin × marketplace)
CREATE TABLE listings (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  skin_id        UUID NOT NULL REFERENCES skins(id) ON DELETE CASCADE,
  marketplace_id UUID NOT NULL REFERENCES marketplaces(id) ON DELETE CASCADE,
  price_usd      NUMERIC(10,2) NOT NULL,
  price_raw      NUMERIC(10,2),
  currency       CHAR(3) NOT NULL DEFAULT 'USD',
  float_value    NUMERIC(18,16),
  listing_url    TEXT,
  fetched_at     TIMESTAMPTZ NOT NULL,
  is_stale       BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (skin_id, marketplace_id)
);

-- Historical snapshots for price charts
CREATE TABLE price_history (
  id             BIGSERIAL PRIMARY KEY,
  skin_id        UUID NOT NULL REFERENCES skins(id) ON DELETE CASCADE,
  marketplace_id UUID NOT NULL REFERENCES marketplaces(id) ON DELETE CASCADE,
  min_price_usd  NUMERIC(10,2),
  avg_price_usd  NUMERIC(10,2),
  listing_count  INTEGER,
  snapshot_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- FX conversion rates (base: USD)
CREATE TABLE fx_rates (
  currency    CHAR(3) PRIMARY KEY,
  rate_to_usd NUMERIC(12,6) NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL
);

-- Poller diagnostics
CREATE TABLE poll_log (
  id             BIGSERIAL PRIMARY KEY,
  marketplace_id UUID NOT NULL REFERENCES marketplaces(id) ON DELETE CASCADE,
  status         TEXT NOT NULL CHECK (status IN ('ok', 'rate_limited', 'error')),
  items_fetched  INTEGER NOT NULL DEFAULT 0,
  ran_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX idx_listings_skin_fetched   ON listings(skin_id, fetched_at DESC);
CREATE INDEX idx_listings_float          ON listings(float_value) WHERE float_value IS NOT NULL;
CREATE INDEX idx_listings_price          ON listings(price_usd);
CREATE INDEX idx_price_history_skin_time ON price_history(skin_id, snapshot_at DESC);
CREATE INDEX idx_poll_log_marketplace    ON poll_log(marketplace_id, ran_at DESC);

-- Auto-cleanup: delete price_history older than 90 days
-- Run this periodically (pg_cron or nightly job)
-- DELETE FROM price_history WHERE snapshot_at < NOW() - INTERVAL '90 days';
