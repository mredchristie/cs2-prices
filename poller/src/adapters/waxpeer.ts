import type { MarketplaceAdapter, NormalisedListing } from '../types/listing.js'

interface WaxpeerItem {
  name: string
  min: number       // price in USD × 1000 (milli-dollars)
  count: number
}

interface WaxpeerResponse {
  success: boolean
  items: WaxpeerItem[]
}

export class WaxpeerAdapter implements MarketplaceAdapter {
  slug = 'waxpeer'

  async fetch(): Promise<NormalisedListing[]> {
    const res = await fetch('https://api.waxpeer.com/v1/prices?game=csgo', {
      headers: { 'Accept': 'application/json' },
    })

    if (res.status === 429) throw new Error('rate_limited')
    if (!res.ok) throw new Error(`Waxpeer API error: ${res.status}`)

    const body = await res.json() as WaxpeerResponse
    if (!body.success || !Array.isArray(body.items)) throw new Error('Waxpeer unexpected response shape')

    const now = new Date()
    const listings: NormalisedListing[] = []

    for (const item of body.items) {
      if (!item.min || item.min <= 0 || item.count === 0) continue
      const price_usd = item.min / 1000 // milli-dollars → USD

      listings.push({
        market_hash_name: item.name,
        marketplace: this.slug,
        price_raw: price_usd,
        currency: 'USD',
        price_usd,
        float_value: undefined,
        listing_url: `https://waxpeer.com/csgo?search=${encodeURIComponent(item.name)}`,
        fetched_at: now,
      })
    }

    return listings
  }
}
