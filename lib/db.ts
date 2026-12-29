import { neon } from "@neondatabase/serverless"

const globalForDb = globalThis as typeof globalThis & {
  dbSql?: ReturnType<typeof neon>
  dbTableReady?: Promise<void>
}

function getSql(): ReturnType<typeof neon> {
  if (!globalForDb.dbSql) {
    const connectionString = process.env.DATABASE_URL

    if (!connectionString) {
      throw new Error("DATABASE_URL is not set")
    }

    globalForDb.dbSql = neon(connectionString)
  }

  return globalForDb.dbSql
}

function ensureTable(): Promise<void> {
  if (!globalForDb.dbTableReady) {
    globalForDb.dbTableReady = getSql()(`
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

  const rows = await getSql()(
    "SELECT value FROM app_data WHERE key = $1 LIMIT 1",
    [key],
  )

  if (rows.length === 0) return null

  const value: unknown = rows[0].value

  return Array.isArray(value) ? (value as T[]) : []
}

export async function setCollection<T = unknown>(
  key: string,
  data: T[],
): Promise<void> {
  await ensureTable()

  await getSql()(
    `INSERT INTO app_data (key, value, updated_at)
     VALUES ($1, $2::jsonb, now())
     ON CONFLICT (key)
     DO UPDATE SET
       value = EXCLUDED.value,
       updated_at = now()`,
    [key, JSON.stringify(data)],
  )
}
