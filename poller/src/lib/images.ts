import { db } from './db.js'

interface ByMykelItem {
  name: string
  image: string
}

const ENDPOINTS = [
  'https://raw.githubusercontent.com/ByMykel/CSGO-API/main/public/api/en/skins.json',
  'https://raw.githubusercontent.com/ByMykel/CSGO-API/main/public/api/en/stickers.json',
  'https://raw.githubusercontent.com/ByMykel/CSGO-API/main/public/api/en/agents.json',
  'https://raw.githubusercontent.com/ByMykel/CSGO-API/main/public/api/en/graffiti.json',
  'https://raw.githubusercontent.com/ByMykel/CSGO-API/main/public/api/en/music_kits.json',
  'https://raw.githubusercontent.com/ByMykel/CSGO-API/main/public/api/en/patches.json',
  'https://raw.githubusercontent.com/ByMykel/CSGO-API/main/public/api/en/collectibles.json',
]

const EXTERIOR_RE = / \((Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)$/

function normalizeKey(name: string): string {
  return name
    .replace(/^★ StatTrak™ /, '★ ')  // "★ StatTrak™ Butterfly Knife" → "★ Butterfly Knife"
    .replace(/^StatTrak™ /, '')       // "StatTrak™ AK-47" → "AK-47"
    .replace(/^Souvenir /, '')
    .replace(EXTERIOR_RE, '')
    .trim()
}

function normalizeKeyNoPhase(name: string): string {
  return normalizeKey(name)
    .replace(/ Phase \d+$/, '')
    .replace(/ (Ruby|Sapphire|Black Pearl|Emerald)$/, '')
}

async function fetchItems(url: string): Promise<ByMykelItem[]> {
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' } })
    if (!res.ok) return []
    return res.json() as Promise<ByMykelItem[]>
  } catch {
    return []
  }
}

export async function refreshImages(): Promise<void> {
  console.log('[images] fetching item images from ByMykel API')

  const imageMap = new Map<string, string>()

  for (const url of ENDPOINTS) {
    const items = await fetchItems(url)
    for (const item of items) {
      if (!item.name || !item.image) continue
      imageMap.set(item.name, item.image)
      const norm = normalizeKey(item.name)
      if (norm !== item.name) imageMap.set(norm, item.image)
      const normNoPhase = normalizeKeyNoPhase(item.name)
      if (normNoPhase !== norm) imageMap.set(normNoPhase, item.image)
    }
  }

  console.log(`[images] loaded ${imageMap.size} image mappings`)

  // Only update skins that don't have an image yet
  const { rows } = await db.query<{ market_hash_name: string }>(
    `SELECT market_hash_name FROM skins WHERE image_url IS NULL`
  )

  const names: string[] = []
  const urls: string[] = []

  for (const row of rows) {
    const mhn = row.market_hash_name
    const url =
      imageMap.get(mhn) ??
      imageMap.get(normalizeKey(mhn)) ??
      imageMap.get(normalizeKeyNoPhase(mhn))
    if (url) {
      names.push(mhn)
      urls.push(url)
    }
  }

  if (names.length === 0) {
    console.log('[images] no new images to update')
    return
  }

  await db.query(`
    UPDATE skins SET image_url = updates.image_url
    FROM (
      SELECT unnest($1::text[]) AS market_hash_name,
             unnest($2::text[]) AS image_url
    ) updates
    WHERE skins.market_hash_name = updates.market_hash_name
  `, [names, urls])

  console.log(`[images] updated ${names.length} / ${rows.length} skins`)
}
