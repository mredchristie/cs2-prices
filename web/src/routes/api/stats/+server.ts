import { json } from '@sveltejs/kit'
import { db } from '$lib/db'
import type { RequestHandler } from './$types'

export const GET: RequestHandler = async () => {
  const result = await db.query(`
    SELECT
      (SELECT COUNT(*) FROM skins)                                         AS total_skins,
      (SELECT COUNT(*) FROM listings WHERE is_stale = false)               AS total_listings,
      (SELECT COUNT(*) FROM marketplaces WHERE is_active = true)           AS total_marketplaces,
      (SELECT MAX(fetched_at) FROM listings)                               AS last_updated
  `)

  return json(result.rows[0])
}
