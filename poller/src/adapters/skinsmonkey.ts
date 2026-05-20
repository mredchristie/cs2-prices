import type { MarketplaceAdapter, NormalisedListing } from '../types/listing.js'

export class SkinsMonkeyAdapter implements MarketplaceAdapter {
  slug = 'skinsmonkey'

  async fetch(): Promise<NormalisedListing[]> {
    console.warn('[skinsmonkey] no free API available — skipping')
    return []
  }
}
