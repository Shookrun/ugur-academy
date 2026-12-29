import { neon } from "@neondatabase/serverless"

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

async function withRetry<T>(operation: () => Promise<T>): Promise<T> {
  let lastError: unknown

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await operation()
    } catch (error) {
      lastError = error

      if (attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, 300 * 2 ** attempt))
      }
    }
  }

  throw lastError
}

export async function getCollection<T = unknown>(
  key: string,
): Promise<T[] | null> {
  const rows = (await withRetry(() =>
    getSql()`
      SELECT value
      FROM app_data
      WHERE key = ${key}
      LIMIT 1
    `,
  )) as unknown as Array<{ value: unknown }>

  if (rows.length === 0) return null

  const value = rows[0].value

  return Array.isArray(value) ? (value as T[]) : []
}

export async function setCollection<T = unknown>(
  key: string,
  data: T[],
): Promise<void> {
  await withRetry(() =>
    getSql()`
      INSERT INTO app_data (key, value, updated_at)
      VALUES (${key}, ${JSON.stringify(data)}::jsonb, now())
      ON CONFLICT (key)
      DO UPDATE SET
        value = EXCLUDED.value,
        updated_at = now()
    `,
  )
}
