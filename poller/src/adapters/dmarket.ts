import crypto from 'node:crypto'
import type { MarketplaceAdapter, NormalisedListing } from '../types/listing.js'

interface DMarketItem {
  title: string
  price: { USD: string }
  extra?: { floatValue?: number }
}

interface DMarketResponse {
  objects: DMarketItem[]
  cursor?: string
}

export class DMarketAdapter implements MarketplaceAdapter {
  slug = 'dmarket'
  private publicKey: string | undefined
  private privateKey: string | undefined

  constructor(publicKey?: string, privateKey?: string) {
    this.publicKey = publicKey || undefined
    this.privateKey = privateKey || undefined
  }

  // DMarket uses ed25519 — private key is 64-byte hex (seed[32] + pubkey[32])
  private sign(method: string, pathWithQuery: string, timestamp: string): string {
    const stringToSign = method.toUpperCase() + pathWithQuery + timestamp
    const seed = Buffer.from(this.privateKey!.slice(0, 64), 'hex')
    // Wrap 32-byte seed in PKCS8 DER for Node crypto (OID 1.3.101.112 = ed25519)
    const pkcs8 = Buffer.concat([
      Buffer.from('302e020100300506032b657004220420', 'hex'),
      seed,
    ])
    const key = crypto.createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' })
    return crypto.sign(null, Buffer.from(stringToSign), key).toString('hex')
  }

  private authHeaders(method: string, pathWithQuery: string): Record<string, string> {
    if (!this.publicKey || !this.privateKey) return {}
    const timestamp = String(Math.floor(Date.now() / 1000))
    const sig = this.sign(method, pathWithQuery, timestamp)
    return {
      'X-Api-Key': this.publicKey,
      'X-Request-Sign': `dmar ed25519 ${sig}`,
      'X-Sign-Date': timestamp,
    }
  }

  async fetch(): Promise<NormalisedListing[]> {
    const cheapest = new Map<string, NormalisedListing>()
    const now = new Date()
    const authenticated = !!(this.publicKey && this.privateKey)
    if (authenticated) {
      console.log('[dmarket] using authenticated API')
    }

    for (const orderDir of ['asc', 'desc'] as const) {
      let cursor: string | undefined

      for (let page = 0; page < 500; page++) {
        const url = new URL('https://api.dmarket.com/exchange/v1/market/items')
        url.searchParams.set('gameId', 'a8db')
        url.searchParams.set('currency', 'USD')
        url.searchParams.set('limit', '100')
        url.searchParams.set('orderBy', 'price')
        url.searchParams.set('orderDir', orderDir)
        if (cursor) url.searchParams.set('cursor', cursor)

        const pathWithQuery = url.pathname + '?' + url.searchParams.toString()
        const res = await fetch(url, {
          headers: {
            'Accept': 'application/json',
            ...this.authHeaders('GET', pathWithQuery),
          },
        })

        if (res.status === 429) throw new Error('rate_limited')
        if (!res.ok) throw new Error(`DMarket API error: ${res.status}`)

        const body = await res.json() as DMarketResponse

        for (const obj of body.objects) {
          const price_usd = Number(obj.price.USD) / 100
          if (!price_usd || price_usd <= 0) continue

          const existing = cheapest.get(obj.title)
          if (!existing || price_usd < existing.price_usd) {
            cheapest.set(obj.title, {
              market_hash_name: obj.title,
              marketplace: this.slug,
              price_raw: price_usd,
              currency: 'USD',
              price_usd,
              float_value: obj.extra?.floatValue ?? undefined,
              listing_url: `https://dmarket.com/ingame-items/item-list/csgo-skins?title=${encodeURIComponent(obj.title)}`,
              fetched_at: now,
            })
          }
        }

        if (!body.cursor || body.objects.length < 100) break
        cursor = body.cursor

        await new Promise(r => setTimeout(r, 100))
      }
    }

    return Array.from(cheapest.values())
  }
}
