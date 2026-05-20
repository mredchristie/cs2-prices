import pg from 'pg'

const { Pool } = pg

let _pool: InstanceType<typeof Pool> | null = null

function getPool() {
  if (!_pool) {
    if (!process.env.DATABASE_URL) {
      throw new Error('DATABASE_URL env var is required')
    }
    _pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 15,
      idleTimeoutMillis: 30_000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
      connectionTimeoutMillis: 30_000,
    })
    _pool.on('error', (err) => {
      console.error('[db] pool client error', err.message)
    })
  }
  return _pool
}

export const db = new Proxy({} as InstanceType<typeof Pool>, {
  get(_target, prop) {
    return (getPool() as any)[prop]
  },
})
