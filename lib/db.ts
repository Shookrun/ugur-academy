
import { Pool } from "@neondatabase/serverless"

const globalForDb = globalThis as typeof globalThis & {
  dbPool?: Pool
  dbTableReady?: Promise<void>
}

function getPool(): Pool {
  if (!globalForDb.dbPool) {
    const connectionString = process.env.DATABASE_URL

    if (!connectionString) {
      throw new Error("DATABASE_URL is not set")
    }

    globalForDb.dbPool = new Pool({ connectionString })
  }

  return globalForDb.dbPool
}

function ensureTable(): Promise<void> {
  if (!globalForDb.dbTableReady) {
    globalForDb.dbTableReady = getPool()
      .query(`
        CREATE TABLE IF NOT EXISTS app_data (
          key text PRIMARY KEY,
          value jsonb NOT NULL,
          updated_at timestamptz NOT NULL DEFAULT now()
        )
      `)
      .then(() => undefined)
      .catch((error) => {
        globalForDb.dbTableReady = undefined
        throw error
      })
  }

  return globalForDb.dbTableReady
}

export async function getCollection<T = unknown>(
  key: string,
): Promise<T[] | null> {
  await ensureTable()

  const result = await getPool().query(
    "SELECT value FROM app_data WHERE key = $1",
    [key],
  )

  if (result.rows.length === 0) return null

  const value: unknown = result.rows[0].value

  return Array.isArray(value) ? (value as T[]) : null
}

export async function setCollection<T = unknown>(
  key: string,
  data: T[],
): Promise<void> {
  await ensureTable()

  await getPool().query(
    `
      INSERT INTO app_data (key, value, updated_at)
      VALUES ($1, $2::jsonb, now())
      ON CONFLICT (key)
      DO UPDATE SET
        value = EXCLUDED.value,
        updated_at = now()
    `,
    [JSON.stringify(data)],
  )
}
