import type { MarketplaceAdapter, NormalisedListing } from '../types/listing.js'

// Pricempire aggregates Buff163 prices — one batch call covers all CS2 items
// Prices are returned in USD (full dollars, not cents)
interface PriceEmpireItem {
  buff?: { price: number; count?: number }
}
type PriceEmpireResponse = Record<string, PriceEmpireItem>

export class PriceEmpireAdapter implements MarketplaceAdapter {
  slug = 'buff163'
  private apiKey: string

  constructor(apiKey: string) {
    if (!apiKey) throw new Error('PriceEmpire requires an API key')
    this.apiKey = apiKey
  }

  async fetch(): Promise<NormalisedListing[]> {
    const url = new URL('https://api.pricempire.com/v3/items/prices')
    url.searchParams.set('api_key', this.apiKey)
    url.searchParams.set('sources', 'buff')
    url.searchParams.set('currency', 'USD')

    const res = await fetch(url)

    if (res.status === 429) throw new Error('rate_limited')
    if (res.status === 401 || res.status === 403) throw new Error('PriceEmpire auth failed — check PRICEMPIRE_API_KEY')
    if (!res.ok) throw new Error(`PriceEmpire API error: ${res.status}`)

    const body = await res.json() as PriceEmpireResponse
    const now = new Date()
    const listings: NormalisedListing[] = []

    for (const [market_hash_name, data] of Object.entries(body)) {
      const buffData = data.buff
      if (!buffData || !buffData.price || buffData.price <= 0) continue

      listings.push({
        market_hash_name,
        marketplace: this.slug,
        price_raw: buffData.price,
        currency: 'USD',
        price_usd: buffData.price,
        float_value: undefined,
        listing_url: `https://buff.163.com/goods/${encodeURIComponent(market_hash_name)}`,
        fetched_at: now,
      })
    }

    return listings
  }
}
