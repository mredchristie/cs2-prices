import { json, error } from '@sveltejs/kit'
import { db } from '$lib/db'
import type { RequestHandler } from './$types'

export const GET: RequestHandler = async ({ params, url }) => {
  const currency = url.searchParams.get('currency') ?? 'USD'

  let fxRate = 1
  if (currency !== 'USD') {
    const fx = await db.query(
      'SELECT rate_to_usd FROM fx_rates WHERE currency = $1',
      [currency]
    )
    if (fx.rows[0]) fxRate = 1 / fx.rows[0].rate_to_usd
  }

  const skinResult = await db.query(
    `SELECT * FROM skins WHERE id = $1`,
    [params.id]
  )

  if (skinResult.rows.length === 0) {
    throw error(404, 'Skin not found')
  }

  const skin = skinResult.rows[0]

  const listingsResult = await db.query(`
    SELECT
      l.price_usd,
      l.price_usd * $2 AS price_display,
      l.price_raw,
      l.currency       AS source_currency,
      l.float_value,
      l.listing_url,
      l.fetched_at,
      m.slug           AS marketplace,
      m.display_name   AS marketplace_name
    FROM listings l
    JOIN marketplaces m ON m.id = l.marketplace_id
    WHERE l.skin_id = $1
    ORDER BY l.price_usd ASC
  `, [params.id, fxRate])

  const historyResult = await db.query(`
    SELECT
      ph.min_price_usd * $2 AS min_price_display,
      ph.avg_price_usd * $2 AS avg_price_display,
      ph.listing_count,
      ph.snapshot_at,
      m.slug AS marketplace
    FROM price_history ph
    JOIN marketplaces m ON m.id = ph.marketplace_id
    WHERE ph.skin_id = $1
    ORDER BY ph.snapshot_at DESC
    LIMIT 90
  `, [params.id, fxRate])

  return json({
    skin,
    listings: listingsResult.rows,
    history: historyResult.rows,
    currency,
  })
}
