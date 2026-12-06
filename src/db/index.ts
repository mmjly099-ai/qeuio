import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export function isCloudSqlConfigured(): boolean {
  return Boolean(
    process.env.SQL_HOST &&
      process.env.SQL_USER &&
      process.env.SQL_PASSWORD &&
      process.env.SQL_DB_NAME
  );
}

// Connection pooling using the mandatory Object Method (lazy, no eager startup probe).
export const createPool = (): Pool => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 10,
      idleTimeoutMillis: 20000,
      connectionTimeoutMillis: 15000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
      allowExitOnIdle: true,
    });

    global._postgresPool.on('error', (err) => {
      // Cloud SQL Developer scale-to-zero closes idle sockets; pool drops and recreates them automatically.
      console.warn('Idle SQL pool client closed/errored:', formatSafePgError(err));
    });
  }
  return global._postgresPool;
};

const TRANSIENT_PG_CODES = new Set([
  'ECONNRESET',
  'EPIPE',
  'ETIMEDOUT',
  'ECONNREFUSED',
  '57P01', // admin_shutdown
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now (scale-to-zero waking up)
  '08000', // connection_exception
  '08003', // connection_does_not_exist
  '08006', // connection_failure
]);

export function isTransientPgConnectionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const visited = new Set<unknown>();
  let cur: any = err;
  while (cur && typeof cur === 'object' && !visited.has(cur)) {
    visited.add(cur);
    const code = typeof cur.code === 'string' ? cur.code : '';
    if (code && TRANSIENT_PG_CODES.has(code)) return true;
    const msg = typeof cur.message === 'string' ? cur.message.toLowerCase() : '';
    if (
      msg.includes('connection terminated unexpectedly') ||
      msg.includes('connection terminated') ||
      msg.includes('client has encountered a connection error') ||
      msg.includes('terminating connection due to administrator command') ||
      msg.includes('server closed the connection unexpectedly') ||
      msg.includes('the database system is starting up') ||
      msg.includes('connection reset by peer') ||
      msg.includes('timeout expired')
    ) {
      return true;
    }
    cur = cur.cause;
  }
  return false;
}

/**
 * Formats a PostgreSQL/Drizzle error safely WITHOUT dumping SQL `params` (which contain customer PII).
 */
export function formatSafePgError(err: unknown): string {
  if (!err) return 'Unknown database error';
  if (typeof err === 'string') return err.slice(0, 200);
  if (typeof err === 'object') {
    const e = err as any;
    const root = e.cause && typeof e.cause === 'object' ? e.cause : e;
    const code = typeof root.code === 'string' ? `[${root.code}] ` : '';
    const msg =
      typeof root.message === 'string'
        ? root.message
        : typeof e.message === 'string'
        ? e.message
        : 'Database error';
    // Strip any Drizzle "Failed query: ... params: ..." tail to prevent PII leakage
    const clean = msg.split('\n')[0].replace(/params:.*$/i, '').trim();
    return `${code}${clean}`.slice(0, 220);
  }
  return 'Database error';
}

/**
 * Retries a PostgreSQL query on transient disconnects (e.g. Cloud SQL scale-to-zero wake-up).
 */
export async function withPgRetry<T>(
  operation: () => Promise<T>,
  maxAttempts: number = 3
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      if (attempt >= maxAttempts || !isTransientPgConnectionError(err)) {
        throw err;
      }
      const delayMs = attempt === 1 ? 400 : 1200;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

const pool = createPool();

export const db = drizzle(pool, { schema });
