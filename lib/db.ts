import { Pool } from "@neondatabase/serverless"

const globalForDb = globalThis as typeof globalThis & {
  dbPool?: Pool
  dbTableReady?: Promise<void>
}

const READ_BATCH_SIZE = 5

function getPool(): Pool {
  if (!globalForDb.dbPool) {
    const connectionString = process.env.DATABASE_URL

    if (!connectionString) {
      throw new Error("DATABASE_URL is not set")
    }

    globalForDb.dbPool = new Pool({
      connectionString,
      max: 4,
      connectionTimeoutMillis: 15000,
      idleTimeoutMillis: 30000,
    })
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

  const pool = getPool()
  const metadata = await pool.query(
    `
      SELECT
        CASE
          WHEN jsonb_typeof(value) = 'array' THEN jsonb_array_length(value)
          ELSE 0
        END AS count
      FROM app_data
      WHERE key = $1
    `,
    [key],
  )

  if (metadata.rows.length === 0) return null

  const count = Number(metadata.rows[0].count)

  if (!Number.isSafeInteger(count) || count < 0) {
    throw new Error(`Invalid collection length: ${key}`)
  }

  const result: T[] = []

  for (let offset = 0; offset < count; offset += READ_BATCH_SIZE) {
    const end = Math.min(offset + READ_BATCH_SIZE - 1, count - 1)

    const batch = await pool.query(
      `
        SELECT COALESCE(
          jsonb_agg(app_data.value -> indexes.idx ORDER BY indexes.idx),
          '[]'::jsonb
        ) AS items
        FROM app_data
        CROSS JOIN LATERAL generate_series($2::integer, $3::integer) AS indexes(idx)
        WHERE app_data.key = $1
      `,
      [key, offset, end],
    )

    const items: unknown = batch.rows[0]?.items

    if (!Array.isArray(items) || items.length !== end - offset + 1) {
      throw new Error(`Failed to read collection batch: ${key}`)
    }

    result.push(...(items as T[]))
  }

  return result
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
    [key, JSON.stringify(data)],
  )
}
