import { ProxyAgent } from 'undici'
import type { MarketplaceAdapter, NormalisedListing } from '../types/listing.js'
import { toUSD } from '../lib/fx.js'

interface Buff163Item {
  goods_id: number
  market_hash_name: string
  sell_min_price: string
  sell_num: number
  buy_max_price: string
}

interface Buff163Response {
  code: string
  data: {
    items: Buff163Item[]
    page_num: number
    page_size: number
    total_count: number
  }
}

export class Buff163Adapter implements MarketplaceAdapter {
  slug = 'buff163'
  private session: string
  private dispatcher: ProxyAgent | undefined

  constructor(session: string, proxyUrl?: string) {
    this.session = session
    this.dispatcher = proxyUrl ? new ProxyAgent(proxyUrl) : undefined
  }

  async fetch(): Promise<NormalisedListing[]> {
    if (!this.session) {
      console.warn('[buff163] BUFF163_SESSION not set — skipping')
      return []
    }
    const listings: NormalisedListing[] = []
    const now = new Date()
    const pageSize = 80
    let pageNum = 1
    let totalPages = 1

    while (pageNum <= totalPages && pageNum <= 125) { // cap at 10,000 items
      const url = new URL('https://buff.163.com/api/market/goods')
      url.searchParams.set('game', 'csgo')
      url.searchParams.set('page_num', String(pageNum))
      url.searchParams.set('page_size', String(pageSize))
      url.searchParams.set('use_suggestive_price', '1')

      const res = await fetch(url, {
        headers: {
          'Cookie': `session=${this.session}`,
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          'Accept': 'application/json',
          'Referer': 'https://buff.163.com/market/',
          'Accept-Language': 'zh-CN,zh;q=0.9',
        },
        // @ts-expect-error — undici dispatcher not in Node fetch types but works at runtime
        dispatcher: this.dispatcher,
      })

      if (res.status === 429) throw new Error('rate_limited')
      if (!res.ok) throw new Error(`Buff163 API error: ${res.status}`)

      // Buff163 returns HTML when rate-limiting without a 429 — stop cleanly
      const contentType = res.headers.get('content-type') ?? ''
      if (!contentType.includes('application/json')) {
        console.warn(`[buff163] non-JSON response on page ${pageNum} — stopping early`)
        break
      }

      const body = await res.json() as Buff163Response

      if (body.code !== 'OK') {
        console.warn(`[buff163] API code ${body.code} on page ${pageNum} — stopping early`)
        break
      }

      const total = body.data.total_count
      totalPages = Math.ceil(total / pageSize)

      for (const item of body.data.items) {
        const minPrice = Number(item.sell_min_price)
        if (!minPrice || minPrice <= 0) continue

        const price_usd = await toUSD(minPrice, 'CNY')

        listings.push({
          market_hash_name: item.market_hash_name,
          marketplace: this.slug,
          price_raw: minPrice,
          currency: 'CNY',
          price_usd,
          float_value: undefined,
          listing_url: `https://buff.163.com/goods/${item.goods_id}`,
          fetched_at: now,
        })
      }

      pageNum++

      // conservative delay — Buff163 blocks after ~5 rapid requests
      await new Promise(r => setTimeout(r, 1500))
    }

    return listings
  }
}
