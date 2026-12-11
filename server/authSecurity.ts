import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

/**
 * B1 Security Hardening — Server-Side Auth, Scrypt Hashing & Token Signing.
 * Zero plaintext passwords, hashes, or admin emails are stored in source code or frontend bundles.
 */

const ADMIN_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const CUSTOMER_SCOPE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export interface ServerAuthConfigRecord {
  email?: string;
  name?: string;
  passwordHash?: string;
  sessionSecret?: string;
  envSeedDigest?: string;
  updatedViaApp?: boolean;
  updatedAt?: string;
}

export interface VerifiedAdminTokenPayload {
  typ: 'admin';
  sub: string;
  email: string;
  role: 'admin';
  iat: number;
  exp: number;
  jti: string;
}

export interface VerifiedCustomerTokenPayload {
  typ: 'cust';
  phoneClean: string;
  customerId?: string;
  trackingNumber?: string;
  iat: number;
  exp: number;
}

function toBase64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function fromBase64Url(str: string): string {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

function sha256Hex(val: string): string {
  return crypto.createHash('sha256').update(val).digest('hex');
}

export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPasswordScrypt(password: string, encoded: string): boolean {
  if (!password || !encoded || typeof encoded !== 'string') return false;
  const parts = encoded.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, storedHex] = parts;
  if (!salt || !storedHex) return false;
  try {
    const derivedBuf = crypto.scryptSync(password, salt, 64);
    const storedBuf = Buffer.from(storedHex, 'hex');
    if (derivedBuf.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(derivedBuf, storedBuf);
  } catch {
    return false;
  }
}

function timingSafeCompareStrings(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function getCurrentEnvSeedDigest(): string {
  const envSeed =
    (process.env.ADMIN_PASSWORD_HASH || '').trim() ||
    (process.env.ADMIN_PASSWORD || '').trim() ||
    '';
  return envSeed ? sha256Hex(envSeed) : '';
}

function resolveSecretFilePath(dataDir?: string): string {
  if (dataDir) {
    return path.join(dataDir, '.darp-auth-config.json');
  }
  const isServerlessRo = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
  if (isServerlessRo) {
    return path.join(os.tmpdir(), 'darp-auth-config.json');
  }
  return path.join(process.cwd(), 'data', '.darp-auth-config.json');
}

export function loadServerAuthConfig(
  dataDir?: string,
  externalStateRecord?: ServerAuthConfigRecord | null
): ServerAuthConfigRecord {
  let fileRecord: ServerAuthConfigRecord = {};
  const candidates = [
    resolveSecretFilePath(dataDir),
    path.join(os.tmpdir(), 'darp-auth-config.json'),
  ];

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        const raw = fs.readFileSync(candidate, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          fileRecord = parsed;
          break;
        }
      }
    } catch {
      // ignore read failure
    }
  }

  if (externalStateRecord && typeof externalStateRecord === 'object') {
    const extTs = new Date(externalStateRecord.updatedAt || 0).getTime();
    const fileTs = new Date(fileRecord.updatedAt || 0).getTime();
    if (extTs >= fileTs) {
      return {
        ...fileRecord,
        ...externalStateRecord,
        sessionSecret: externalStateRecord.sessionSecret || fileRecord.sessionSecret,
      };
    }
  }

  return fileRecord;
}

export function saveServerAuthConfig(
  record: ServerAuthConfigRecord,
  dataDir?: string
): ServerAuthConfigRecord {
  const updated: ServerAuthConfigRecord = {
    ...record,
    updatedAt: record.updatedAt || new Date().toISOString(),
  };

  const targetPath = resolveSecretFilePath(dataDir);
  const targets = [targetPath, path.join(os.tmpdir(), 'darp-auth-config.json')];

  for (const target of targets) {
    try {
      const dir = path.dirname(target);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(target, JSON.stringify(updated, null, 2), { mode: 0o600 });
      break;
    } catch {
      // Read-only filesystem (e.g., Vercel /var/task): continue to tmp fallback
    }
  }

  return updated;
}

let warnedMissingSessionSecret = false;

export function getOrInitSessionSecret(
  dataDir?: string,
  externalStateRecord?: ServerAuthConfigRecord | null,
  onPersist?: (updated: ServerAuthConfigRecord) => void
): { secret: string; fromEnv: boolean } {
  const envSecret = (process.env.DARP_SESSION_SECRET || '').trim();
  if (envSecret && envSecret.length >= 16) {
    return { secret: envSecret, fromEnv: true };
  }

  const existing = loadServerAuthConfig(dataDir, externalStateRecord);
  if (existing.sessionSecret && existing.sessionSecret.length >= 32) {
    if (!warnedMissingSessionSecret && !process.env.VITEST) {
      warnedMissingSessionSecret = true;
      console.warn(
        '[SECURITY] DARP_SESSION_SECRET env var is not set; using persisted server auth secret. Set DARP_SESSION_SECRET in Vercel for multi-instance session stability.'
      );
    }
    return { secret: existing.sessionSecret, fromEnv: false };
  }

  const generated = crypto.randomBytes(32).toString('hex');
  const nextRecord = saveServerAuthConfig(
    {
      ...existing,
      sessionSecret: generated,
    },
    dataDir
  );
  if (onPersist) {
    onPersist(nextRecord);
  }

  if (!warnedMissingSessionSecret && !process.env.VITEST) {
    warnedMissingSessionSecret = true;
    console.warn(
      '[SECURITY] DARP_SESSION_SECRET env var is not set; generated and persisted local server secret. Set DARP_SESSION_SECRET in Vercel Environment Variables before production traffic.'
    );
  }

  return { secret: generated, fromEnv: false };
}

export function resolveConfiguredAdminEmail(config?: ServerAuthConfigRecord | null): string {
  const envEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const cfgEmail = (config?.email || '').trim().toLowerCase();
  const currentSeed = getCurrentEnvSeedDigest();

  // If Vercel ADMIN_PASSWORD / ADMIN_PASSWORD_HASH rotated cleanly, envEmail takes precedence
  if (envEmail && (!config?.updatedViaApp || (currentSeed && currentSeed !== config?.envSeedDigest))) {
    return envEmail;
  }
  return cfgEmail || envEmail;
}

export function hasAdminCredentialsConfigured(config?: ServerAuthConfigRecord | null): {
  configured: boolean;
  envConfigured: boolean;
  appConfigured: boolean;
} {
  const envEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const envSecretPresent = Boolean(
    (process.env.ADMIN_PASSWORD_HASH || '').trim() || (process.env.ADMIN_PASSWORD || '').trim()
  );
  const envConfigured = Boolean(envEmail && envSecretPresent);
  const appConfigured = Boolean(
    config?.email && config.email.trim() && config?.passwordHash && config.passwordHash.startsWith('scrypt$')
  );
  return {
    configured: envConfigured || appConfigured,
    envConfigured,
    appConfigured,
  };
}

export function isUsingTransitionalDefaultAuth(_config?: ServerAuthConfigRecord | null): boolean {
  return false;
}

export function verifyAdminCredentials(
  emailInput: string,
  passwordInput: string,
  config?: ServerAuthConfigRecord | null
): {
  valid: boolean;
  resolvedEmail: string;
  resolvedName: string;
  usingTransitionalDefault: boolean;
} {
  const cleanEmail = String(emailInput || '').trim().toLowerCase();
  const expectedEmail = resolveConfiguredAdminEmail(config);
  const envEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const resolvedName = config?.name || 'مالك ومدير Darp';

  const currentEnvSeedDigest = getCurrentEnvSeedDigest();
  const envHash = (process.env.ADMIN_PASSWORD_HASH || '').trim();
  const envPass = (process.env.ADMIN_PASSWORD || '').trim();

  // Check if app-stored custom password hash is active and NOT superseded by rotated env vars
  const hasActiveAppOverride = Boolean(
    config?.passwordHash &&
      config?.updatedViaApp &&
      expectedEmail &&
      (!currentEnvSeedDigest || currentEnvSeedDigest === config?.envSeedDigest)
  );

  if (hasActiveAppOverride && config?.passwordHash) {
    const emailMatches = cleanEmail === expectedEmail;
    const passMatches = verifyPasswordScrypt(passwordInput, config.passwordHash);
    return {
      valid: emailMatches && passMatches,
      resolvedEmail: expectedEmail,
      resolvedName,
      usingTransitionalDefault: false,
    };
  }

  // Env-configured password hash or password (Vercel / server env vars)
  if ((envHash || envPass) && envEmail) {
    const emailMatches = cleanEmail === envEmail;
    const passMatches = envHash
      ? verifyPasswordScrypt(passwordInput, envHash)
      : timingSafeCompareStrings(passwordInput, envPass);
    return {
      valid: emailMatches && passMatches,
      resolvedEmail: envEmail,
      resolvedName,
      usingTransitionalDefault: false,
    };
  }

  // Server-only persisted hash fallback (e.g. .darp-auth-config.json)
  if (config?.passwordHash && config?.email) {
    const cfgEmail = config.email.trim().toLowerCase();
    const emailMatches = Boolean(cfgEmail && cleanEmail === cfgEmail);
    const passMatches = verifyPasswordScrypt(passwordInput, config.passwordHash);
    return {
      valid: emailMatches && passMatches,
      resolvedEmail: cfgEmail,
      resolvedName,
      usingTransitionalDefault: false,
    };
  }

  // Fail closed when no admin credentials are configured in env or server auth config
  return {
    valid: false,
    resolvedEmail: '',
    resolvedName,
    usingTransitionalDefault: false,
  };
}

export function createUpdatedAdminAuthRecord(
  existing: ServerAuthConfigRecord | null | undefined,
  params: { newPassword: string; newEmail?: string; name?: string }
): ServerAuthConfigRecord {
  const nextEmail = params.newEmail?.trim().toLowerCase() || resolveConfiguredAdminEmail(existing);
  return {
    ...(existing || {}),
    email: nextEmail,
    name: params.name || existing?.name || 'مالك ومدير Darp',
    passwordHash: hashPasswordScrypt(params.newPassword),
    envSeedDigest: getCurrentEnvSeedDigest(),
    updatedViaApp: true,
    updatedAt: new Date().toISOString(),
  };
}

export function createSignedAdminToken(secret: string, email: string): string {
  const now = Date.now();
  const payload: VerifiedAdminTokenPayload = {
    typ: 'admin',
    sub: 'admin-01',
    email: email.trim().toLowerCase(),
    role: 'admin',
    iat: now,
    exp: now + ADMIN_SESSION_TTL_MS,
    jti: crypto.randomBytes(8).toString('hex'),
  };
  const encoded = toBase64Url(JSON.stringify(payload));
  const sig = toBase64Url(crypto.createHmac('sha256', secret).update(encoded).digest());
  return `v1.${encoded}.${sig}`;
}

export function verifySignedAdminToken(
  secret: string,
  token: string,
  revokedJtis?: Set<string>
): VerifiedAdminTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');

  if (parts.length === 3 && parts[0] === 'v1') {
    const [, encoded, sig] = parts;
    if (!encoded || !sig) return null;
    const expectedSig = toBase64Url(crypto.createHmac('sha256', secret).update(encoded).digest());
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    try {
      const parsed = JSON.parse(fromBase64Url(encoded)) as VerifiedAdminTokenPayload;
      if (
        !parsed ||
        parsed.typ !== 'admin' ||
        parsed.role !== 'admin' ||
        typeof parsed.exp !== 'number' ||
        parsed.exp <= Date.now()
      ) {
        return null;
      }
      if (revokedJtis && parsed.jti && revokedJtis.has(parsed.jti)) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  return null;
}

export function createCustomerScopeToken(
  secret: string,
  scope: { phoneClean: string; customerId?: string; trackingNumber?: string }
): string {
  const now = Date.now();
  const payload: VerifiedCustomerTokenPayload = {
    typ: 'cust',
    phoneClean: scope.phoneClean,
    ...(scope.customerId ? { customerId: scope.customerId } : {}),
    ...(scope.trackingNumber ? { trackingNumber: scope.trackingNumber } : {}),
    iat: now,
    exp: now + CUSTOMER_SCOPE_TTL_MS,
  };
  const encoded = toBase64Url(JSON.stringify(payload));
  const sig = toBase64Url(crypto.createHmac('sha256', secret).update(encoded).digest());
  return `c1.${encoded}.${sig}`;
}

export function verifyCustomerScopeToken(
  secret: string,
  token: string | undefined | null
): VerifiedCustomerTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'c1') return null;
  const [, encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = toBase64Url(crypto.createHmac('sha256', secret).update(encoded).digest());
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(fromBase64Url(encoded)) as VerifiedCustomerTokenPayload;
    if (
      !parsed ||
      parsed.typ !== 'cust' ||
      !parsed.phoneClean ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function sanitizeLogoUrl(raw: unknown): { ok: boolean; value?: string; error?: string } {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: true, value: '/logo.png' };
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'صيغة رابط الشعار غير صالحة' };
  }
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: '/logo.png' };

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('data:text/') ||
    lower.startsWith('data:image/svg')
  ) {
    return { ok: false, error: 'رابط الشعار غير مسموح لأسباب أمنية' };
  }

  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.length > 512) {
      return { ok: false, error: 'مسار الشعار المحلي غير صالح' };
    }
    return { ok: true, value: trimmed };
  }

  if (lower.startsWith('https://') || lower.startsWith('http://')) {
    if (trimmed.length > 1024) {
      return { ok: false, error: 'رابط الشعار طويل جداً' };
    }
    return { ok: true, value: trimmed };
  }

  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=]+$/i.test(trimmed)) {
    if (trimmed.length > 250_000) {
      return { ok: false, error: 'حجم صورة الشعار كبير جداً (الحد الأقصى 200 كيلوبايت)' };
    }
    return { ok: true, value: trimmed };
  }

  return { ok: false, error: 'رابط الشعار يجب أن يبدأ بـ https:// أو /logo.png أو صورة Base64 آمنة' };
}
