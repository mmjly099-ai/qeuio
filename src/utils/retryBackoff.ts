/**
 * B4-B: Centralized Retry Classifier & Exponential Backoff with Jitter.
 *
 * Strictly classifies Firestore / HTTP / Network errors so non-retryable errors
 * (`permission-denied`, `invalid-argument`) never create retry storms,
 * `unauthenticated` retries auth refresh at most ONCE, and `429 / resource-exhausted`
 * honours `Retry-After` cooldowns without hammering quota limits.
 */

export type RetryErrorCategory =
  | 'quota_exceeded'
  | 'transient_unavailable'
  | 'network'
  | 'permission_denied'
  | 'invalid_argument'
  | 'unauthenticated'
  | 'unknown';

export interface ClassifiedRetryError {
  category: RetryErrorCategory;
  retryable: boolean;
  /** Maximum automatic retries permitted for this category (0 = never retry). */
  maxRetries: number;
  /** Optional Retry-After delay parsed from response headers/error (ms). */
  retryAfterMs: number | null;
  /** Defer retry until browser reports `online` if true. */
  waitForOnline: boolean;
  /** Safe user-facing Arabic summary (never includes secrets/tokens). */
  arabicReason: string;
  rawCode: string;
}

export interface BackoffOptions {
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** Jitter ratio between 0 and 1 (default 0.3 => +/-30%). */
  jitterRatio?: number;
  retryAfterMs?: number | null;
  /** Optional deterministic RNG override strictly for unit tests (returns [0, 1)). */
  random?: () => number;
}

/**
 * Parses an HTTP `Retry-After` header value (seconds or HTTP-date) into milliseconds.
 */
export function parseRetryAfterMs(headerValue: string | number | null | undefined): number | null {
  if (headerValue === null || headerValue === undefined) return null;
  if (typeof headerValue === 'number') {
    return Number.isFinite(headerValue) && headerValue > 0 ? Math.round(headerValue * 1000) : null;
  }
  const trimmed = String(headerValue).trim();
  if (!trimmed) return null;
  const asSeconds = Number(trimmed);
  if (Number.isFinite(asSeconds) && asSeconds >= 0) {
    return Math.round(asSeconds * 1000);
  }
  const asDate = Date.parse(trimmed);
  if (Number.isFinite(asDate)) {
    const diff = asDate - Date.now();
    return diff > 0 ? diff : 0;
  }
  return null;
}

export function classifyRetryError(
  err: unknown,
  options?: { status?: number; retryAfterHeader?: string | number | null }
): ClassifiedRetryError {
  const status = options?.status ?? Number((err as any)?.status || (err as any)?.httpStatus || 0);
  const rawCode = String((err as any)?.code || '').toLowerCase();
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  const retryAfterMs =
    parseRetryAfterMs(options?.retryAfterHeader ?? (err as any)?.retryAfter) ?? null;

  // 1. 429 / resource-exhausted (Quota)
  if (
    status === 429 ||
    rawCode.includes('resource-exhausted') ||
    msg.includes('resource-exhausted') ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota exceeded') ||
    msg.includes('quota limit exceeded') ||
    msg.includes('http 429') ||
    msg.includes('firestore rest 429')
  ) {
    return {
      category: 'quota_exceeded',
      retryable: true,
      maxRetries: 2,
      retryAfterMs: retryAfterMs ?? 60_000,
      waitForOnline: false,
      arabicReason: 'تم بلوغ حد الطلبات المؤقت لقاعدة البيانات — تمت تهدئة المحاولات تلقائياً.',
      rawCode: rawCode || 'resource-exhausted',
    };
  }

  // 2. 403 / permission-denied — NEVER retry automatically
  if (
    status === 403 ||
    rawCode.includes('permission-denied') ||
    msg.includes('permission_denied') ||
    msg.includes('permission-denied') ||
    msg.includes('missing or insufficient permissions') ||
    msg.includes('http 403')
  ) {
    return {
      category: 'permission_denied',
      retryable: false,
      maxRetries: 0,
      retryAfterMs: null,
      waitForOnline: false,
      arabicReason: 'تم رفض العملية بسبب الصلاحيات — يرجى التحقق من جلسة المدير المصرح لها.',
      rawCode: rawCode || 'permission-denied',
    };
  }

  // 3. 400 / invalid-argument / failed-precondition — NEVER retry automatically
  if (
    status === 400 ||
    rawCode.includes('invalid-argument') ||
    msg.includes('invalid_argument') ||
    msg.includes('invalid-argument') ||
    msg.includes('http 400')
  ) {
    return {
      category: 'invalid_argument',
      retryable: false,
      maxRetries: 0,
      retryAfterMs: null,
      waitForOnline: false,
      arabicReason: 'البيانات المرسلة غير صالحة — أُوقفت إعادة المحاولة لمنع فشل متكرر.',
      rawCode: rawCode || 'invalid-argument',
    };
  }

  // 4. 401 / unauthenticated — refresh auth ONCE only
  if (
    status === 401 ||
    rawCode.includes('unauthenticated') ||
    msg.includes('unauthenticated') ||
    msg.includes('http 401') ||
    msg.includes('token expired')
  ) {
    return {
      category: 'unauthenticated',
      retryable: true,
      maxRetries: 1,
      retryAfterMs: 500,
      waitForOnline: false,
      arabicReason: 'انتهت صلاحية جلسة المصادقة — محاولة تجديد واحدة فقط.',
      rawCode: rawCode || 'unauthenticated',
    };
  }

  // 5. 503 / unavailable / deadline-exceeded / timeout
  if (
    status === 503 ||
    status === 504 ||
    status === 502 ||
    rawCode.includes('unavailable') ||
    rawCode.includes('deadline-exceeded') ||
    msg.includes('unavailable') ||
    msg.includes('deadline-exceeded') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('http 503')
  ) {
    return {
      category: 'transient_unavailable',
      retryable: true,
      maxRetries: 4,
      retryAfterMs,
      waitForOnline: false,
      arabicReason: 'الخدمة غير متاحة مؤقتاً — ستُعاد المحاولة تدريجياً.',
      rawCode: rawCode || (status ? `http-${status}` : 'unavailable'),
    };
  }

  // 6. Network / offline errors — wait for online
  if (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('err_network') ||
    msg.includes('err_internet_disconnected') ||
    msg.includes('offline')
  ) {
    return {
      category: 'network',
      retryable: true,
      maxRetries: 5,
      retryAfterMs: null,
      waitForOnline: true,
      arabicReason: 'انقطع الاتصال بالإنترنت — محفوظة في الطابور وستُزامَن عند عودة الاتصال.',
      rawCode: rawCode || 'network-error',
    };
  }

  return {
    category: 'unknown',
    retryable: true,
    maxRetries: 2,
    retryAfterMs: null,
    waitForOnline: false,
    arabicReason: 'تعذر إتمام العملية مؤقتاً — محفوظة في طابور الانتظار.',
    rawCode: rawCode || 'unknown',
  };
}

/**
 * Computes capped exponential backoff delay with symmetric jitter.
 * Never returns less than `retryAfterMs` when supplied.
 */
export function computeBackoffDelayMs(attempt: number, options?: BackoffOptions): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  const base = Math.max(100, options?.baseDelayMs ?? 1000);
  const maxDelay = Math.max(base, options?.maxDelayMs ?? 5 * 60 * 1000);
  const jitterRatio = Math.min(0.5, Math.max(0, options?.jitterRatio ?? 0.3));
  const rng = options?.random ?? Math.random;

  const expDelay = Math.min(maxDelay, base * Math.pow(2, safeAttempt));
  const jitterOffset = (rng() * 2 - 1) * jitterRatio * expDelay;
  const withJitter = Math.max(100, Math.round(expDelay + jitterOffset));

  if (options?.retryAfterMs !== null && options?.retryAfterMs !== undefined && options.retryAfterMs > 0) {
    return Math.min(maxDelay, Math.max(withJitter, Math.round(options.retryAfterMs)));
  }
  return Math.min(maxDelay, withJitter);
}

export async function executeWithRetryBackoff<T>(
  fn: (attempt: number) => Promise<T>,
  options?: {
    maxAttempts?: number;
    baseDelayMs?: number;
    maxDelayMs?: number;
    onAuthRefresh?: () => Promise<void>;
    onRetry?: (info: { attempt: number; delayMs: number; classified: ClassifiedRetryError }) => void;
    sleepFn?: (ms: number) => Promise<void>;
    random?: () => number;
  }
): Promise<T> {
  const cap = Math.max(1, options?.maxAttempts ?? 4);
  const sleep = options?.sleepFn ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  let authRefreshed = false;
  let lastError: unknown;

  for (let attempt = 0; attempt < cap; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastError = err;
      const classified = classifyRetryError(err);
      const allowedRetries = Math.min(cap - 1, classified.maxRetries);

      if (!classified.retryable || attempt >= allowedRetries) {
        throw err;
      }

      if (classified.category === 'unauthenticated') {
        if (authRefreshed || !options?.onAuthRefresh) {
          throw err;
        }
        authRefreshed = true;
        await options.onAuthRefresh();
      }

      const delayMs = computeBackoffDelayMs(attempt, {
        baseDelayMs: options?.baseDelayMs ?? 500,
        maxDelayMs: options?.maxDelayMs ?? 30_000,
        retryAfterMs: classified.retryAfterMs,
        random: options?.random,
      });

      options?.onRetry?.({ attempt: attempt + 1, delayMs, classified });
      await sleep(delayMs);
    }
  }

  throw lastError;
}
