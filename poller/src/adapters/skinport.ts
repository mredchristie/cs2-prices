import type { MarketplaceAdapter, NormalisedListing } from '../types/listing.js'
import { toUSD } from '../lib/fx.js'

interface SkinportItem {
  market_hash_name: string
  currency: string
  suggested_price: number
  item_page: string
  market_page: string
  min_price: number | null
  max_price: number | null
  mean_price: number | null
  quantity: number
}

// Skinport returns all Doppler phases under the same market_hash_name.
// The market_page URL contains ?phase=N which identifies the actual phase.
const DOPPLER_PHASE: Record<number, string> = {
  2: 'Phase 1', 3: 'Phase 2', 4: 'Phase 3', 5: 'Phase 4',
  6: 'Sapphire', 7: 'Ruby', 8: 'Black Pearl',
}
const GAMMA_PHASE: Record<number, string> = {
  2: 'Phase 1', 3: 'Phase 2', 4: 'Phase 3', 5: 'Phase 4',
  9: 'Emerald',
}

function remapDopplerPhase(market_hash_name: string, market_page: string): string {
  const isGamma   = market_hash_name.includes('Gamma Doppler')
  const isDoppler = market_hash_name.includes('| Doppler') || isGamma
  if (!isDoppler) return market_hash_name

  let phase: number | null = null
  try {
    phase = Number(new URL(market_page).searchParams.get('phase')) || null
  } catch { /* ignore invalid URLs */ }

  if (!phase) return market_hash_name

  const map   = isGamma ? GAMMA_PHASE : DOPPLER_PHASE
  const label = map[phase]
  if (!label) return market_hash_name

  // "★ Knife | Doppler (FN)" → "★ Knife | Doppler Phase 3 (FN)"
  // "★ Knife | Gamma Doppler (FN)" → "★ Knife | Gamma Doppler Phase 1 (FN)"
  const base = isGamma ? 'Gamma Doppler' : 'Doppler'
  return market_hash_name.replace(`| ${base}`, `| ${base} ${label}`)
}

export class SkinportAdapter implements MarketplaceAdapter {
  slug = 'skinport'

  async fetch(): Promise<NormalisedListing[]> {
    const credentials = Buffer.from(
      `${process.env.SKINPORT_CLIENT_ID}:${process.env.SKINPORT_CLIENT_SECRET}`
    ).toString('base64')

    const res = await fetch(
      'https://api.skinport.com/v1/items?app_id=730&currency=EUR',
      {
        headers: {
          'Authorization': `Basic ${credentials}`,
          'Accept': 'application/json',
        },
      }
    )


    if (res.status === 429) throw new Error('rate_limited')
    if (!res.ok) throw new Error(`Skinport API error: ${res.status}`)

    const items = await res.json() as SkinportItem[]
    const now = new Date()

    const listings: NormalisedListing[] = []

    for (const item of items) {
      // skip items with no active listings
      if (item.min_price === null) continue

      const price_raw = item.min_price // already in EUR (float)
      const price_usd = await toUSD(price_raw, 'EUR')
      const market_hash_name = remapDopplerPhase(item.market_hash_name, item.market_page)

      listings.push({
        market_hash_name,
        marketplace: this.slug,
        price_raw,
        currency: 'EUR',
        price_usd,
        float_value: undefined, // Skinport doesn't expose per-listing float
        listing_url: item.market_page,
        fetched_at: now,
      })
    }

    return listings
  }
}
