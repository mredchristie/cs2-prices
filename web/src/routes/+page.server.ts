import { db } from '$lib/db'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = async () => {
  const result = await db.query(`
    SELECT
      (SELECT COUNT(DISTINCT l.skin_id) FROM listings l JOIN marketplaces m ON m.id = l.marketplace_id WHERE m.is_active = true) AS total_skins,
      (SELECT COUNT(*) FROM listings l JOIN marketplaces m ON m.id = l.marketplace_id WHERE m.is_active = true)                  AS total_listings,
      (SELECT MAX(l.fetched_at) FROM listings l JOIN marketplaces m ON m.id = l.marketplace_id WHERE m.is_active = true)         AS last_updated,
      (
        SELECT json_agg(t) FROM (
          SELECT s.market_hash_name, s.exterior, l.price_usd, m.display_name AS marketplace
          FROM listings l
          JOIN skins s ON s.id = l.skin_id
          JOIN marketplaces m ON m.id = l.marketplace_id
          ORDER BY l.price_usd DESC
          LIMIT 5
        ) t
      ) AS top_skins
  `)

  const row = result.rows[0]
  return {
    stats: {
      total_skins: row.total_skins,
      total_listings: row.total_listings,
      last_updated: row.last_updated,
    },
    topSkins: row.top_skins ?? [],
  }
}
