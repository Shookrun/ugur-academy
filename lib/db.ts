import { setDefaultResultOrder } from "node:dns"
import { neon } from "@neondatabase/serverless"

setDefaultResultOrder("ipv4first")

const globalForDb = globalThis as typeof globalThis & {
  dbSql?: ReturnType<typeof neon>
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

export async function getCollection<T = unknown>(
  key: string,
): Promise<T[] | null> {
  const rows = (await getSql()`
    SELECT value
    FROM app_data
    WHERE key = ${key}
    LIMIT 1
  `) as unknown as Array<{ value: unknown }>

  if (rows.length === 0) return null

  const value = rows[0].value

  return Array.isArray(value) ? (value as T[]) : []
}

export async function setCollection<T = unknown>(
  key: string,
  data: T[],
): Promise<void> {
  await getSql()`
    INSERT INTO app_data (key, value, updated_at)
    VALUES (${key}, ${JSON.stringify(data)}::jsonb, now())
    ON CONFLICT (key)
    DO UPDATE SET
      value = EXCLUDED.value,
      updated_at = now()
  `
}
