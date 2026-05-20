import { json } from '@sveltejs/kit'
import { db } from '$lib/db'
import type { RequestHandler } from './$types'

export const GET: RequestHandler = async ({ url }) => {
  const query = url.searchParams.get('q')?.trim() ?? ''
  const limit = Math.min(Number(url.searchParams.get('limit') ?? 50), 100)
  const offset = Number(url.searchParams.get('offset') ?? 0)
  const minFloat = url.searchParams.get('float_min')
  const maxFloat = url.searchParams.get('float_max')
  const minPrice = url.searchParams.get('price_min')
  const maxPrice = url.searchParams.get('price_max')
  const currency = url.searchParams.get('currency') ?? 'EUR'

  const conditions: string[] = []
  const params: unknown[] = []
  let p = 1

  if (query) {
    const tokens = query.split(/\s+/).filter(Boolean)
    for (const token of tokens) {
      const normalized = token.toLowerCase().replace(/[^a-z0-9]/g, '')
      conditions.push(`(
        s.market_hash_name ILIKE $${p++}
        OR regexp_replace(lower(s.market_hash_name), '[^a-z0-9]', '', 'g') LIKE $${p++}
      )`)
      params.push(`%${token}%`, `%${normalized}%`)
    }
  }

  // float filters — only CSFloat has float values
  if (minFloat) {
    conditions.push(`s.id IN (
      SELECT l2.skin_id FROM listings l2
      JOIN marketplaces m2 ON m2.id = l2.marketplace_id
      WHERE m2.slug = 'csfloat' AND l2.float_value >= $${p++}
    )`)
    params.push(Number(minFloat))
  }
  if (maxFloat) {
    conditions.push(`s.id IN (
      SELECT l2.skin_id FROM listings l2
      JOIN marketplaces m2 ON m2.id = l2.marketplace_id
      WHERE m2.slug = 'csfloat' AND l2.float_value <= $${p++}
    )`)
    params.push(Number(maxFloat))
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''

  // Snapshot WHERE-only params for the count query (before HAVING/currency params are added)
  const whereParams = [...params]

  // price filters apply to avg display price
  const havingParts: string[] = []
  if (minPrice) {
    havingParts.push(`AVG(l.price_raw * (src_fx.rate_to_usd / disp_fx.rate_to_usd)) >= $${p++}`)
    params.push(Number(minPrice))
  }
  if (maxPrice) {
    havingParts.push(`AVG(l.price_raw * (src_fx.rate_to_usd / disp_fx.rate_to_usd)) <= $${p++}`)
    params.push(Number(maxPrice))
  }
  const having = havingParts.length > 0 ? `HAVING ${havingParts.join(' AND ')}` : ''

  params.push(currency)
  const currencyParam = p++

  const [rowsResult, countResult] = await Promise.all([
    db.query(`
      SELECT
        s.id,
        s.market_hash_name,
        s.weapon_type,
        s.skin_name,
        s.exterior,
        s.rarity,
        s.image_url,
        s.stattrak,
        AVG(l.price_usd)                                                        AS avg_price_usd,
        AVG(l.price_raw * (src_fx.rate_to_usd / disp_fx.rate_to_usd))          AS avg_price_display,
        json_object_agg(
          m.slug,
          json_build_object(
            'display_name',  m.display_name,
            'price_display', ROUND((l.price_raw * (src_fx.rate_to_usd / disp_fx.rate_to_usd))::numeric, 2),
            'price_usd',     l.price_usd,
            'float_value',   l.float_value,
            'listing_url',   l.listing_url,
            'fetched_at',    l.fetched_at
          )
        )                                                                        AS marketplaces,
        MAX(CASE WHEN m.slug = 'csfloat' THEN l.float_value END)                AS float_value,
        MAX(l.fetched_at)                                                        AS fetched_at
      FROM listings l
      JOIN skins s          ON s.id = l.skin_id
      JOIN marketplaces m   ON m.id = l.marketplace_id AND m.is_active = true
      JOIN fx_rates src_fx  ON src_fx.currency  = l.currency
      JOIN fx_rates disp_fx ON disp_fx.currency = $${currencyParam}
      ${where}
      GROUP BY s.id
      ${having}
      ORDER BY AVG(l.price_usd) ASC
      LIMIT $${p} OFFSET $${p + 1}
    `, [...params, limit, offset]),

    db.query(`
      SELECT COUNT(DISTINCT s.id)
      FROM listings l
      JOIN skins s ON s.id = l.skin_id
      JOIN marketplaces m ON m.id = l.marketplace_id AND m.is_active = true
      ${where}
    `, whereParams),
  ])

  return json({
    skins: rowsResult.rows.map((r) => ({
      ...r,
      avg_price_usd: Number(r.avg_price_usd),
      avg_price_display: Number(r.avg_price_display),
      float_value: r.float_value !== null ? Number(r.float_value) : null,
    })),
    total: Number(countResult.rows[0].count),
    currency,
    limit,
    offset,
  })
}
