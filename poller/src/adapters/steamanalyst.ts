import type { MarketplaceAdapter, NormalisedListing } from '../types/listing.js'

interface SteamAnalystItem {
  market_name: string
  current_price: string | number
  avg_price_7_days?: string | number
  avg_price_30_days?: string | number
  // rare items (>$400) use suggested amounts instead
  suggested_amount_avg?: string | number
  suggested_amount_min?: string | number
  // manipulation
  ongoing_price_manipulation?: number
  safe_price?: string | number
  // meta
  img?: string
  rarity?: string
}

export class SteamAnalystAdapter implements MarketplaceAdapter {
  slug = 'steam'
  private apiKey: string

  constructor(apiKey: string) {
    this.apiKey = apiKey
  }

  async fetch(): Promise<NormalisedListing[]> {
    if (!this.apiKey) {
      console.warn('[steamanalyst] STEAMANALYST_API_KEY not set — skipping')
      return []
    }

    const res = await fetch(`https://api.steamanalyst.com/v2/${this.apiKey}`, {
      headers: { Accept: 'application/json' },
    })

    if (res.status === 429) throw new Error('rate_limited')
    if (!res.ok) throw new Error(`SteamAnalyst API error: ${res.status}`)

    const items = await res.json() as SteamAnalystItem[]
    const now = new Date()
    const listings: NormalisedListing[] = []

    for (const item of items) {
      if (!item.market_name) continue

      // Use safe_price when manipulation detected; prefer 7-day avg; fall back to current
      const raw = item.ongoing_price_manipulation && item.safe_price
        ? Number(item.safe_price)
        : Number(item.avg_price_7_days ?? item.suggested_amount_avg ?? item.current_price)

      if (!raw || raw <= 0) continue

      listings.push({
        market_hash_name: item.market_name,
        marketplace: this.slug,
        price_raw: raw,
        currency: 'USD',
        price_usd: raw,
        float_value: undefined,
        listing_url: `https://steamcommunity.com/market/listings/730/${encodeURIComponent(item.market_name)}`,
        fetched_at: now,
      })
    }

    return listings
  }
}
