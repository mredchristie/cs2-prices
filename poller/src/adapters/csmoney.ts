import type { MarketplaceAdapter, NormalisedListing } from '../types/listing.js'

export class CsMoneyAdapter implements MarketplaceAdapter {
  slug = 'csmoney'

  async fetch(): Promise<NormalisedListing[]> {
    console.warn('[csmoney] no free API available — skipping')
    return []
  }
}
