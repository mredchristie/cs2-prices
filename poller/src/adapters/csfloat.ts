import type { MarketplaceAdapter, NormalisedListing } from '../types/listing.js'

interface CSFloatListing {
  id: string
  price: number
  item: {
    market_hash_name: string
    float_value: number
    inspect_link?: string
  }
}

interface CSFloatResponse {
  data: CSFloatListing[]
  cursor?: string
}

export class CSFloatAdapter implements MarketplaceAdapter {
  slug = 'csfloat'
  private apiKey: string

  constructor(apiKey: string) {
    if (!apiKey) throw new Error('CSFloat requires an API key')
    this.apiKey = apiKey
  }

  async fetch(): Promise<NormalisedListing[]> {
    // cheapest listing seen per market_hash_name
    const cheapest = new Map<string, NormalisedListing>()
    let cursor: string | undefined
    const now = new Date()
    const limit = 50

    for (let page = 0; page < 300; page++) {
      const url = new URL('https://csfloat.com/api/v1/listings')
      url.searchParams.set('limit', String(limit))
      url.searchParams.set('type', 'buy_now')
      if (cursor) url.searchParams.set('cursor', cursor)

      const res = await fetch(url, {
        headers: { Authorization: this.apiKey },
      })

      if (res.status === 429) throw new Error('rate_limited')
      if (!res.ok) throw new Error(`CSFloat API error: ${res.status}`)

      const body = await res.json() as CSFloatResponse

      for (const listing of body.data) {
        const price_usd = listing.price / 100 // cents → USD
        const name = listing.item.market_hash_name

        const existing = cheapest.get(name)
        if (!existing || price_usd < existing.price_usd) {
          cheapest.set(name, {
            market_hash_name: name,
            marketplace: this.slug,
            price_raw: price_usd,
            currency: 'USD',
            price_usd,
            float_value: listing.item.float_value,
            listing_url: `https://csfloat.com/item/${listing.id}`,
            fetched_at: now,
          })
        }
      }

      if (!body.cursor || body.data.length < limit) break
      cursor = body.cursor

      // throttle to avoid rate limits — 300 pages × 300ms = ~90s total
      await new Promise(r => setTimeout(r, 300))
    }

    return Array.from(cheapest.values())
  }
}
