# cs2-prices

CS2 skin price aggregator — pulls live prices from multiple marketplaces and exposes them via a SvelteKit frontend.

## Services

| Service | Description |
|---------|-------------|
| `db` | PostgreSQL 16 — stores skins, listings, price history |
| `redis` | Cache layer for hot queries |
| `poller` | Node.js service — polls marketplace APIs on a cron schedule |
| `web` | SvelteKit frontend — search, compare, filter |

## Quick start

```bash
cp .env.example .env
# edit .env — set POSTGRES_PASSWORD at minimum

# production
docker compose up -d

# development (hot reload)
docker compose -f docker-compose.yml -f docker-compose.dev.yml up
```

## First run

On first `docker compose up`, Postgres will automatically run `db/migrations/001_init.sql` which creates all tables and seeds the marketplace registry.

The poller will then run immediately on startup, so you should see listings populate within a couple of minutes (Skinport + DMarket don't need API keys).

## Environment variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `POSTGRES_PASSWORD` | ✓ | — | Postgres password |
| `POSTGRES_USER` | | `cs2` | Postgres username |
| `POLL_INTERVAL_SEC` | | `600` | How often to poll marketplaces (seconds) |
| `CSFLOAT_API_KEY` | | — | CSFloat API key — adapter disabled if not set |
| `ORIGIN` | | `http://localhost:3000` | SvelteKit origin for CSRF |

## Adapters

| Marketplace | API key needed | Float data |
|-------------|---------------|------------|
| Skinport | No | No |
| DMarket | No | Sometimes |
| CSFloat | Yes | Yes |
| CS.Money | No (scraped) | Yes |

## Price history retention

`price_history` grows unboundedly — run this periodically (or set up pg_cron):

```sql
DELETE FROM price_history WHERE snapshot_at < NOW() - INTERVAL '90 days';
```
