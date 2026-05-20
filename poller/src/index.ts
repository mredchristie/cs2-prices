import cron from 'node-cron'
import { db } from './lib/db.js'
import { refreshFxRates } from './lib/fx.js'
import { refreshImages } from './lib/images.js'
import { SkinportAdapter } from './adapters/skinport.js'
import { CSFloatAdapter } from './adapters/csfloat.js'
import { DMarketAdapter } from './adapters/dmarket.js'
import { WaxpeerAdapter } from './adapters/waxpeer.js'
import { Buff163Adapter } from './adapters/buff163.js'
import { CsMoneyAdapter } from './adapters/csmoney.js'
import { SkinsMonkeyAdapter } from './adapters/skinsmonkey.js'
import { SteamAnalystAdapter } from './adapters/steamanalyst.js'
import type { MarketplaceAdapter, NormalisedListing, PollStatus } from './types/listing.js'

// --- Adapters ---
const adapters: MarketplaceAdapter[] = [
  new SkinportAdapter(),
  ...(process.env.CSFLOAT_API_KEY
    ? [new CSFloatAdapter(process.env.CSFLOAT_API_KEY)]
    : []),
  new WaxpeerAdapter(),
  new DMarketAdapter(process.env.DMARKET_PUBLIC_KEY, process.env.DMARKET_PRIVATE_KEY),
  new Buff163Adapter(process.env.BUFF163_SESSION ?? '', process.env.BUFF163_PROXY),
  new CsMoneyAdapter(),
  new SkinsMonkeyAdapter(),
  ...(process.env.STEAMANALYST_API_KEY
    ? [new SteamAnalystAdapter(process.env.STEAMANALYST_API_KEY)]
    : []),
]

function parseSkinMeta(market_hash_name: string): {
  weapon_type: string | null
  skin_name: string | null
  exterior: string | null
  stattrak: boolean
} {
  const stattrak = market_hash_name.includes('StatTrak™')
  let clean = market_hash_name
    .replace(/^★ /, '')
    .replace(/^Souvenir /, '')
    .replace(/StatTrak™ /, '')

  const exteriorMatch = clean.match(/\s*\((Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)$/)
  const exterior = exteriorMatch ? exteriorMatch[1] : null
  if (exteriorMatch) clean = clean.slice(0, -exteriorMatch[0].length)

  const pipeIdx = clean.indexOf(' | ')
  if (pipeIdx !== -1) {
    return { weapon_type: clean.slice(0, pipeIdx).trim(), skin_name: clean.slice(pipeIdx + 3).trim(), exterior, stattrak }
  }
  return { weapon_type: null, skin_name: clean.trim(), exterior, stattrak }
}

// --- DB writes ---
async function upsertListings(listings: NormalisedListing[]): Promise<void> {
  if (listings.length === 0) return

  const marketplace = listings[0].marketplace
  let filtered = listings

  // Bulk CSFloat sanity check vs Skinport reference prices (one query instead of one per listing)
  if (marketplace === 'csfloat') {
    const names = [...new Set(listings.map(l => l.market_hash_name))]
    const ref = await db.query<{ market_hash_name: string; price_usd: string }>(`
      SELECT s.market_hash_name, l.price_usd
      FROM listings l
      JOIN skins s ON s.id = l.skin_id
      JOIN marketplaces m ON m.id = l.marketplace_id
      WHERE s.market_hash_name = ANY($1) AND m.slug = 'skinport'
    `, [names])
    const skinportPrices = new Map(ref.rows.map(r => [r.market_hash_name, Number(r.price_usd)]))
    filtered = listings.filter(l => {
      const sp = skinportPrices.get(l.market_hash_name)
      return !sp || l.price_usd >= sp * 0.15
    })
  }

  if (filtered.length === 0) return

  // Deduplicate by market_hash_name — Skinport can return the same name multiple times
  // (e.g. Doppler variants whose phase URL param is missing both collapse to the same name)
  const deduped = new Map<string, NormalisedListing>()
  for (const l of filtered) deduped.set(l.market_hash_name, l)
  filtered = [...deduped.values()]

  const metas = filtered.map(l => ({ ...parseSkinMeta(l.market_hash_name), mhn: l.market_hash_name }))

  // Batch upsert all skins in one query
  await db.query(`
    INSERT INTO skins (market_hash_name, weapon_type, skin_name, exterior, stattrak)
    SELECT mhn, weapon_type, skin_name, exterior::exterior_enum, stattrak
    FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::boolean[])
      AS t(mhn, weapon_type, skin_name, exterior, stattrak)
    ON CONFLICT (market_hash_name) DO UPDATE
      SET weapon_type = COALESCE(skins.weapon_type, EXCLUDED.weapon_type),
          skin_name   = COALESCE(skins.skin_name, EXCLUDED.skin_name),
          exterior    = COALESCE(skins.exterior, EXCLUDED.exterior),
          stattrak    = EXCLUDED.stattrak
  `, [
    metas.map(m => m.mhn),
    metas.map(m => m.weapon_type),
    metas.map(m => m.skin_name),
    metas.map(m => m.exterior),
    metas.map(m => m.stattrak),
  ])

  // Batch upsert all listings in one query
  await db.query(`
    INSERT INTO listings (skin_id, marketplace_id, price_usd, price_raw, currency, float_value, listing_url, fetched_at, is_stale)
    SELECT s.id, m.id, v.price_usd, v.price_raw, v.currency, v.float_value, v.listing_url, v.fetched_at, false
    FROM unnest($1::text[], $2::numeric[], $3::numeric[], $4::text[], $5::numeric[], $6::text[], $7::timestamptz[])
      AS v(mhn, price_usd, price_raw, currency, float_value, listing_url, fetched_at)
    JOIN skins s ON s.market_hash_name = v.mhn
    CROSS JOIN (SELECT id FROM marketplaces WHERE slug = $8) m
    ON CONFLICT (skin_id, marketplace_id) DO UPDATE
      SET price_usd   = EXCLUDED.price_usd,
          price_raw   = EXCLUDED.price_raw,
          float_value = EXCLUDED.float_value,
          listing_url = EXCLUDED.listing_url,
          fetched_at  = EXCLUDED.fetched_at,
          is_stale    = false
  `, [
    filtered.map(l => l.market_hash_name),
    filtered.map(l => l.price_usd),
    filtered.map(l => l.price_raw),
    filtered.map(l => l.currency),
    filtered.map(l => l.float_value ?? null),
    filtered.map(l => l.listing_url ?? null),
    filtered.map(l => l.fetched_at),
    marketplace,
  ])
}

async function snapshotHistory(listings: NormalisedListing[], marketplace: string): Promise<void> {
  const grouped = new Map<string, number[]>()
  for (const l of listings) {
    const prices = grouped.get(l.market_hash_name) ?? []
    prices.push(l.price_usd)
    grouped.set(l.market_hash_name, prices)
  }

  const names: string[] = []
  const mins: number[] = []
  const avgs: number[] = []
  const counts: number[] = []

  for (const [name, prices] of grouped) {
    names.push(name)
    mins.push(Math.min(...prices))
    avgs.push(prices.reduce((a, b) => a + b, 0) / prices.length)
    counts.push(prices.length)
  }

  // Batch insert all history rows in one query
  await db.query(`
    INSERT INTO price_history (skin_id, marketplace_id, min_price_usd, avg_price_usd, listing_count, snapshot_at)
    SELECT s.id, m.id, v.min_price, v.avg_price, v.listing_count, NOW()
    FROM unnest($1::text[], $2::numeric[], $3::numeric[], $4::integer[])
      AS v(mhn, min_price, avg_price, listing_count)
    JOIN skins s ON s.market_hash_name = v.mhn
    CROSS JOIN (SELECT id FROM marketplaces WHERE slug = $5) m
  `, [names, mins, avgs, counts, marketplace])
}

async function logPoll(marketplace: string, status: PollStatus, itemsFetched: number): Promise<void> {
  await db.query(`
    INSERT INTO poll_log (marketplace_id, status, items_fetched, ran_at)
    SELECT id, $2, $3, NOW() FROM marketplaces WHERE slug = $1
  `, [marketplace, status, itemsFetched])
}

// --- Poll runner ---
async function runAdapter(adapter: MarketplaceAdapter): Promise<void> {
  console.log(`[poller] starting ${adapter.slug}`)
  try {
    const listings = await adapter.fetch()
    await upsertListings(listings)
    await snapshotHistory(listings, adapter.slug)
    await logPoll(adapter.slug, 'ok', listings.length)
    console.log(`[poller] ${adapter.slug} ✓ ${listings.length} listings`)
  } catch (err: unknown) {
    const status: PollStatus = err instanceof Error && err.message === 'rate_limited'
      ? 'rate_limited'
      : 'error'
    await logPoll(adapter.slug, status, 0)
    console.error(`[poller] ${adapter.slug} ✗`, err)
  }
}

async function pollAll(slugFilter?: string[]): Promise<void> {
  const toRun = slugFilter ? adapters.filter(a => slugFilter.includes(a.slug)) : adapters
  console.log(`[poller] poll cycle started (${toRun.map(a => a.slug).join(', ')})`)
  for (const adapter of toRun) {
    await runAdapter(adapter)
  }
  console.log('[poller] poll cycle complete')
}

// --- Startup ---
async function main() {
  console.log('[poller] starting up')

  await refreshFxRates()

  // Skinport + Waxpeer + CSFloat + Steam on startup
  await pollAll(['skinport', 'waxpeer', 'csfloat', 'steam'])

  // backfill images after the startup poll so newly created skins get images immediately
  await refreshImages()

  const pollIntervalSec = Number(process.env.POLL_INTERVAL_SEC ?? 600)
  const cronExpr = `*/${Math.floor(pollIntervalSec / 60)} * * * *`

  cron.schedule('0 * * * *', async () => {
    console.log('[fx] refreshing rates')
    await refreshFxRates()
  })

  cron.schedule('0 3 * * *', async () => {
    await refreshImages()
  })

  // Skinport, Waxpeer, DMarket on regular interval
  cron.schedule(cronExpr, () => pollAll(['skinport', 'waxpeer', 'dmarket']))

  // CSFloat has a strict daily rate limit — poll every 4 hours only
  cron.schedule('0 */4 * * *', () => pollAll(['csfloat']))

  // Buff163 data updates ~daily; 6h cadence gives fresh prices without hammering the session
  cron.schedule('0 */6 * * *', () => pollAll(['buff163']))

  // SteamAnalyst: single-call bulk endpoint, poll every 2h (12 req/day, well within free tier)
  cron.schedule('0 */2 * * *', () => pollAll(['steam']))

  console.log(`[poller] scheduled — polling every ${pollIntervalSec}s`)
}

main().catch((err) => {
  console.error('[poller] fatal error', err)
  process.exit(1)
})
