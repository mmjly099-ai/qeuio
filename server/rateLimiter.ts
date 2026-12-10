import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type express from 'express';

/**
 * B1 Security Hardening — Hybrid Persistent Rate Limiter ($0 Extra Infrastructure)
 *
 * Combines:
 * 1) Fast in-memory sliding-window buckets for warm serverless / Node instances.
 * 2) Persistent file-backed JSON snapshots (with PostgreSQL `app_state` mirror hook
 *    when Cloud SQL is configured) so login lockouts & AI/tracking quotas survive
 *    local restarts and same-container cold starts.
 * 3) HMAC-signed `HttpOnly` rate-limit state cookie (`_darp_rl`) so browser sessions
 *    cannot bypass quotas simply by hitting a cold Vercel serverless instance.
 */

interface CookieBucketEntry {
  c: number; // count
  r: number; // resetAt epoch ms
}

type PersistedBucketStore = Record<string, number[]>;

const RATE_COOKIE_NAME = '_darp_rl';
const memoryBuckets = new Map<string, number[]>();
let diskLoaded = false;
let diskDirty = false;
let lastDiskFlushAt = 0;

function resolveRateLimitFilePath(): string {
  const isServerlessRo = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
  if (isServerlessRo) {
    return path.join(os.tmpdir(), 'darp-rate-limits.json');
  }
  return path.join(process.cwd(), 'data', '.darp-rate-limits.json');
}

function loadBucketsFromDiskOnce(): void {
  if (diskLoaded || process.env.VITEST) {
    diskLoaded = true;
    return;
  }
  diskLoaded = true;
  const candidates = [
    resolveRateLimitFilePath(),
    path.join(os.tmpdir(), 'darp-rate-limits.json'),
  ];
  const now = Date.now();
  for (const file of candidates) {
    try {
      if (!fs.existsSync(file)) continue;
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as PersistedBucketStore;
      if (parsed && typeof parsed === 'object') {
        for (const [k, stamps] of Object.entries(parsed)) {
          if (Array.isArray(stamps)) {
            const fresh = stamps.filter((ts) => typeof ts === 'number' && now - ts < 15 * 60_000);
            if (fresh.length > 0) memoryBuckets.set(k, fresh);
          }
        }
        return;
      }
    } catch {
      // ignore corrupted or unreadable file
    }
  }
}

function flushBucketsToDiskThrottled(force = false): void {
  if (process.env.VITEST) return;
  const now = Date.now();
  if (!force && (!diskDirty || now - lastDiskFlushAt < 5000)) return;
  diskDirty = false;
  lastDiskFlushAt = now;

  const obj: PersistedBucketStore = {};
  for (const [k, list] of memoryBuckets.entries()) {
    const fresh = list.filter((ts) => now - ts < 15 * 60_000);
    if (fresh.length > 0) {
      obj[k] = fresh.slice(-100);
    }
  }

  const targets = [
    resolveRateLimitFilePath(),
    path.join(os.tmpdir(), 'darp-rate-limits.json'),
  ];
  for (const target of targets) {
    try {
      const dir = path.dirname(target);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(target, JSON.stringify(obj), { mode: 0o600 });
      return;
    } catch {
      // ignore RO error and fallback to /tmp
    }
  }
}

export function hydrateRateLimitBuckets(externalBuckets?: PersistedBucketStore | null): void {
  if (!externalBuckets || typeof externalBuckets !== 'object') return;
  const now = Date.now();
  for (const [k, stamps] of Object.entries(externalBuckets)) {
    if (!Array.isArray(stamps)) continue;
    const existing = memoryBuckets.get(k) || [];
    const merged = Array.from(new Set([...existing, ...stamps]))
      .filter((ts) => typeof ts === 'number' && now - ts < 15 * 60_000)
      .sort((a, b) => a - b)
      .slice(-100);
    if (merged.length > 0) memoryBuckets.set(k, merged);
  }
}

export function exportSecurityRateBuckets(): PersistedBucketStore {
  const now = Date.now();
  const out: PersistedBucketStore = {};
  for (const [k, stamps] of memoryBuckets.entries()) {
    if (!k.startsWith('auth:') && !k.startsWith('ai:')) continue;
    const fresh = stamps.filter((ts) => now - ts < 15 * 60_000);
    if (fresh.length > 0) out[k] = fresh.slice(-100);
  }
  return out;
}

export function resetAllRateLimiters(): void {
  memoryBuckets.clear();
  diskDirty = false;
}

export function getClientIp(req: express.Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  if (!cookieHeader) return map;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key) {
      try {
        map[key] = decodeURIComponent(val);
      } catch {
        map[key] = val;
      }
    }
  }
  return map;
}

function readSignedRateCookie(
  req: express.Request,
  secret: string
): Record<string, CookieBucketEntry> {
  try {
    const raw = parseCookies(req.headers.cookie)[RATE_COOKIE_NAME];
    if (!raw) return {};
    const dot = raw.lastIndexOf('.');
    if (dot <= 0) return {};
    const b64 = raw.slice(0, dot);
    const sig = raw.slice(dot + 1);
    const expected = crypto.createHmac('sha256', secret).update(b64).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return {};
    const parsed = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed;
  } catch {
    return {};
  }
}

function writeSignedRateCookie(
  res: express.Response,
  secret: string,
  state: Record<string, CookieBucketEntry>
): void {
  try {
    if (res.headersSent) return;
    const now = Date.now();
    const compact: Record<string, CookieBucketEntry> = {};
    for (const [k, entry] of Object.entries(state)) {
      if (entry && typeof entry.r === 'number' && entry.r > now && typeof entry.c === 'number') {
        compact[k] = entry;
      }
    }
    const b64 = Buffer.from(JSON.stringify(compact)).toString('base64url');
    const sig = crypto.createHmac('sha256', secret).update(b64).digest('base64url');
    const isSecure = Boolean(process.env.VERCEL || process.env.NODE_ENV === 'production');
    const attrs = [
      `${RATE_COOKIE_NAME}=${encodeURIComponent(`${b64}.${sig}`)}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      'Max-Age=900',
    ];
    if (isSecure) attrs.push('Secure');
    res.setHeader('Set-Cookie', attrs.join('; '));
  } catch {
    // ignore cookie serialization failure
  }
}

export interface PersistentRateLimiterOptions {
  scope: string;
  windowMs: number;
  getMaxRequests: () => number;
  errorMessage: (retryAfterSec: number) => string;
  getSecret: () => string;
  onSecurityPersist?: (buckets: PersistedBucketStore) => void;
  persistImmediatelyOnBlock?: boolean;
}

export function createPersistentRateLimiter(options: PersistentRateLimiterOptions) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    loadBucketsFromDiskOnce();

    const maxRequests = Math.max(1, options.getMaxRequests());
    const windowMs = Math.max(1000, options.windowMs);
    const ip = getClientIp(req);
    const bucketKey = `${options.scope}:${ip}`;
    const now = Date.now();
    const secret = options.getSecret();

    // 1. Check in-memory/disk sliding-window timestamps
    const prev = memoryBuckets.get(bucketKey) || [];
    const recent = prev.filter((ts) => now - ts < windowMs);

    // 2. Check signed HttpOnly cookie state (survives Serverless cold starts across instances)
    const cookieMap = readSignedRateCookie(req, secret);
    const cookieEntry = cookieMap[options.scope];
    const cookieActive = Boolean(cookieEntry && cookieEntry.r > now);
    const cookieCount = cookieActive ? Math.max(0, cookieEntry.c) : 0;

    const effectiveCount = Math.max(recent.length, cookieCount);

    if (effectiveCount >= maxRequests) {
      const oldestMem = recent[0] ?? now;
      const memRemaining = recent.length >= maxRequests ? windowMs - (now - oldestMem) : 0;
      const cookieRemaining = cookieActive && cookieCount >= maxRequests ? cookieEntry.r - now : 0;
      const retryAfterSec = Math.max(1, Math.ceil(Math.max(memRemaining, cookieRemaining) / 1000));

      res.setHeader('Retry-After', String(retryAfterSec));
      if (options.persistImmediatelyOnBlock) {
        flushBucketsToDiskThrottled(true);
        if (options.onSecurityPersist) options.onSecurityPersist(exportSecurityRateBuckets());
      }
      return res.status(429).json({
        success: false,
        statusCode: 429,
        retryAfterSec,
        error: options.errorMessage(retryAfterSec),
      });
    }

    recent.push(now);
    memoryBuckets.set(bucketKey, recent);
    diskDirty = true;

    const nextResetAt = cookieActive ? cookieEntry.r : now + windowMs;
    cookieMap[options.scope] = {
      c: effectiveCount + 1,
      r: nextResetAt,
    };
    writeSignedRateCookie(res, secret, cookieMap);

    if (memoryBuckets.size > 3000) {
      for (const [k, list] of memoryBuckets.entries()) {
        if (list.length === 0 || now - list[list.length - 1] >= 15 * 60_000) {
          memoryBuckets.delete(k);
        }
      }
    }

    flushBucketsToDiskThrottled(Boolean(options.persistImmediatelyOnBlock));
    if (options.persistImmediatelyOnBlock && options.onSecurityPersist) {
      options.onSecurityPersist(exportSecurityRateBuckets());
    }

    next();
  };
}
