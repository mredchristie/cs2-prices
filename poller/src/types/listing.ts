export interface NormalisedListing {
  market_hash_name: string
  marketplace: string
  price_raw: number
  currency: string
  price_usd: number
  float_value?: number
  listing_url?: string
  fetched_at: Date
}

export interface MarketplaceAdapter {
  slug: string
  fetch(): Promise<NormalisedListing[]>
}

export type PollStatus = 'ok' | 'rate_limited' | 'error'
