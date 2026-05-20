import { db } from './db.js'

const FX_TTL_MS = 60 * 60 * 1000 // refresh hourly

let ratesCache: Record<string, number> = {}
let cacheUpdatedAt = 0

export async function refreshFxRates(): Promise<void> {
  const res = await fetch('https://api.frankfurter.app/latest?base=USD')
  if (!res.ok) throw new Error(`Frankfurter API error: ${res.status}`)

  const data = await res.json() as { rates: Record<string, number> }
  const rates = { USD: 1, ...data.rates }

  const values = Object.entries(rates)
    .map(([currency, rate]) => `('${currency}', ${1 / rate}, NOW())`)
    .join(',\n')

  await db.query(`
    INSERT INTO fx_rates (currency, rate_to_usd, updated_at)
    VALUES ${values}
    ON CONFLICT (currency) DO UPDATE
      SET rate_to_usd = EXCLUDED.rate_to_usd,
          updated_at  = EXCLUDED.updated_at
  `)

  ratesCache = Object.fromEntries(
    Object.entries(rates).map(([c, r]) => [c, 1 / r])
  )
  ratesCache['USD'] = 1
  cacheUpdatedAt = Date.now()

  console.log(`[fx] refreshed ${Object.keys(rates).length} rates`)
}

export async function toUSD(amount: number, from: string): Promise<number> {
  if (from === 'USD') return amount

  if (Date.now() - cacheUpdatedAt > FX_TTL_MS || !ratesCache[from]) {
    await refreshFxRates()
  }

  const rate = ratesCache[from]
  if (!rate) throw new Error(`No FX rate for currency: ${from}`)
  return amount * rate
}
