import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { ServerDatabase } from '../server/db';
import { createApp, resetTrackingRateLimiter } from '../server';

async function startTestServer(dbPath: string): Promise<{
  db: ServerDatabase;
  server: http.Server;
  baseUrl: string;
}> {
  const db = new ServerDatabase(dbPath);
  const app = createApp(db);
  let baseUrl = '';
  const server = await new Promise<http.Server>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve(srv);
    });
  });
  return { db, server, baseUrl };
}

async function stopTestServer(server: http.Server): Promise<void> {
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

async function httpJson(url: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const json = await res.json().catch(() => null);
  const setCookie = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  return { status: res.status, ok: res.ok, headers: res.headers, setCookie, json };
}

describe('B1 Security Hardening — Auth, API Guards, Customer Scopes & Persistent Rate Limiting', () => {
  let tmpDir: string;
  let dbPath: string;
  const origEnv = { ...process.env };

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'darp-b1-sec-'));
    dbPath = path.join(tmpDir, 'store.json');
    resetTrackingRateLimiter();
  });

  afterEach(() => {
    process.env = { ...origEnv };
    resetTrackingRateLimiter();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('1. Rejects invalid admin logins, authenticates with server scrypt verification, and persists session across cold starts', async () => {
    process.env.DARP_SESSION_SECRET = 'b1-test-stable-secret-at-least-32-chars-long';
    process.env.ADMIN_EMAIL = 'test-admin@darp.local';
    process.env.ADMIN_PASSWORD = 'StrongOwnerPassword#2026';

    const srv1 = await startTestServer(dbPath);
    let token = '';

    try {
      // Wrong password -> 401
      const badLogin = await httpJson(`${srv1.baseUrl}/api/auth/login`, {
        method: 'POST',
        body: JSON.stringify({
          email: 'test-admin@darp.local',
          password: 'WrongPassword123',
        }),
      });
      expect(badLogin.status).toBe(401);
      expect(badLogin.headers.get('cache-control')).toContain('no-store');

      // Wrong email -> 401
      const badEmail = await httpJson(`${srv1.baseUrl}/api/auth/login`, {
        method: 'POST',
        body: JSON.stringify({
          email: 'attacker@example.com',
          password: 'StrongOwnerPassword#2026',
        }),
      });
      expect(badEmail.status).toBe(401);

      // Valid login -> 200 with v1 signed token
      const okLogin = await httpJson(`${srv1.baseUrl}/api/auth/login`, {
        method: 'POST',
        body: JSON.stringify({
          email: 'test-admin@darp.local',
          password: 'StrongOwnerPassword#2026',
        }),
      });
      expect(okLogin.status).toBe(200);
      expect(okLogin.json?.success).toBe(true);
      expect(okLogin.json?.token).toMatch(/^v1\./);
      token = okLogin.json.token;

      // Verify auto-transition-check works for admin on srv1
      const autoAdmin = await httpJson(`${srv1.baseUrl}/api/shipments/auto-transition-check`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(autoAdmin.status).toBe(200);
    } finally {
      await stopTestServer(srv1.server);
    }

    // Simulate Serverless Cold Start: brand-new ServerDatabase + createApp instance
    const srv2 = await startTestServer(dbPath);
    try {
      const verifyColdStart = await httpJson(`${srv2.baseUrl}/api/auth/verify`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(verifyColdStart.status).toBe(200);
      expect(verifyColdStart.json?.valid).toBe(true);
      expect(verifyColdStart.json?.user?.email).toBe('test-admin@darp.local');

      const shipsColdStart = await httpJson(`${srv2.baseUrl}/api/shipments`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(shipsColdStart.status).toBe(200);
      expect(Array.isArray(shipsColdStart.json)).toBe(true);

      // Logout revokes active session token immediately
      const logoutRes = await httpJson(`${srv2.baseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(logoutRes.status).toBe(200);

      const verifyAfterLogout = await httpJson(`${srv2.baseUrl}/api/auth/verify`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(verifyAfterLogout.status).toBe(401);
    } finally {
      await stopTestServer(srv2.server);
    }
  });

  it('2. Supports server-side password change with scrypt persistence, enforces 8+ chars, and invalidates old password', async () => {
    delete process.env.DARP_SESSION_SECRET; // Also verify persisted local session secret works without env var
    process.env.ADMIN_EMAIL = 'test-admin@darp.local';
    process.env.ADMIN_PASSWORD = 'InitialPassword#1';

    const srv1 = await startTestServer(dbPath);
    try {
      const login1 = await httpJson(`${srv1.baseUrl}/api/auth/login`, {
        method: 'POST',
        body: JSON.stringify({
          email: 'test-admin@darp.local',
          password: 'InitialPassword#1',
        }),
      });
      expect(login1.status).toBe(200);
      const token1 = login1.json.token;

      // Reject short password (< 8 chars)
      const shortPass = await httpJson(`${srv1.baseUrl}/api/auth/change-password`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token1}` },
        body: JSON.stringify({
          currentPassword: 'InitialPassword#1',
          newPassword: 'short',
        }),
      });
      expect(shortPass.status).toBe(400);

      // Reject incorrect currentPassword
      const wrongCur = await httpJson(`${srv1.baseUrl}/api/auth/change-password`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token1}` },
        body: JSON.stringify({
          currentPassword: 'NotTheCurrentPassword',
          newPassword: 'RotatedStrongPassword#99',
        }),
      });
      expect(wrongCur.status).toBe(401);

      // Valid password change
      const okChange = await httpJson(`${srv1.baseUrl}/api/auth/change-password`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token1}` },
        body: JSON.stringify({
          currentPassword: 'InitialPassword#1',
          newPassword: 'RotatedStrongPassword#99',
        }),
      });
      expect(okChange.status).toBe(200);
      expect(okChange.json?.success).toBe(true);
      expect(okChange.json?.token).toMatch(/^v1\./);

      // Auth file stores scrypt hash, never plaintext password
      const authFileRaw = fs.readFileSync(path.join(tmpDir, '.darp-auth-config.json'), 'utf8');
      expect(authFileRaw).toContain('scrypt$');
      expect(authFileRaw).not.toContain('RotatedStrongPassword#99');
    } finally {
      await stopTestServer(srv1.server);
    }

    // Restart server (cold start) and confirm old password fails while new password succeeds
    const srv2 = await startTestServer(dbPath);
    try {
      const oldLogin = await httpJson(`${srv2.baseUrl}/api/auth/login`, {
        method: 'POST',
        body: JSON.stringify({
          email: 'test-admin@darp.local',
          password: 'InitialPassword#1',
        }),
      });
      expect(oldLogin.status).toBe(401);

      const newLogin = await httpJson(`${srv2.baseUrl}/api/auth/login`, {
        method: 'POST',
        body: JSON.stringify({
          email: 'test-admin@darp.local',
          password: 'RotatedStrongPassword#99',
        }),
      });
      expect(newLogin.status).toBe(200);
    } finally {
      await stopTestServer(srv2.server);
    }
  });

  it('3. Protects auto-transition-check, settings logoUrl, and enforces scoped customer access on loyalty routes', async () => {
    process.env.DARP_SESSION_SECRET = 'b1-loyalty-test-secret-32-chars-minimum';
    process.env.ADMIN_EMAIL = 'test-admin@darp.local';
    process.env.ADMIN_PASSWORD = 'AdminPass#Loyalty1';

    const srv = await startTestServer(dbPath);
    try {
      // Login admin and seed a clean reward + customer points
      const adminLogin = await httpJson(`${srv.baseUrl}/api/auth/login`, {
        method: 'POST',
        body: JSON.stringify({
          email: 'test-admin@darp.local',
          password: 'AdminPass#Loyalty1',
        }),
      });
      expect(adminLogin.status).toBe(200);
      const adminToken = adminLogin.json.token;

      // Seed customer A and customer B (unique non-demo phones so autoEvaluate doesn't overwrite IDs)
      const custA = {
        id: 'cust-b1-a',
        name: 'عميل أ',
        phone: '778880001',
        referralCode: 'TOP-A001',
        createdAt: new Date().toISOString(),
      };
      const custB = {
        id: 'cust-b1-b',
        name: 'عميل ب',
        phone: '778880002',
        referralCode: 'TOP-B002',
        createdAt: new Date().toISOString(),
      };
      srv.db.saveCustomer(custA);
      srv.db.saveCustomer(custB);
      srv.db.saveShipment({
        id: 'ship-b1-test-a',
        trackingNumber: 'DARP-B1-A01',
        orderNumber: 'ORD-B1-A01',
        customerOrderNumber: 'ORD-B1-A01',
        customerId: custA.id,
        customerName: custA.name,
        phone: custA.phone,
        origin: 'Guangzhou, China',
        destination: 'Sanaa, Yemen',
        currentLocation: 'Sanaa Hub',
        shippingType: 'air',
        status: 'current',
        currentStage: 'arrived_country',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as any);
      srv.db.saveReward({
        id: 'rew-b1-test',
        title: 'قسيمة خصم اختبار',
        description: 'خصم 5$',
        pointsCost: 150,
        discountValue: 5,
        isActive: true,
        rewardType: 'discount_voucher',
        createdAt: new Date().toISOString(),
      });
      srv.db.addPointsLedgerEntry({
        id: 'led-b1-a-1',
        customerId: custA.id,
        customerPhone: custA.phone,
        customerName: custA.name,
        type: 'admin_manual_grant',
        points: 300,
        status: 'available',
        source: 'admin',
        description: 'رصيد تجريبي للعميل أ',
        createdAt: new Date().toISOString(),
        createdBy: 'admin',
      });
      srv.db.addPointsLedgerEntry({
        id: 'led-b1-b-1',
        customerId: custB.id,
        customerPhone: custB.phone,
        customerName: custB.name,
        type: 'admin_manual_grant',
        points: 500,
        status: 'available',
        source: 'admin',
        description: 'رصيد سري للعميل ب',
        createdAt: new Date().toISOString(),
        createdBy: 'admin',
      });

      // A. Unauthenticated auto-transition-check (GET & POST) must return 403
      const unauthAutoPost = await httpJson(`${srv.baseUrl}/api/shipments/auto-transition-check`, {
        method: 'POST',
      });
      const unauthAutoGet = await httpJson(`${srv.baseUrl}/api/shipments/auto-transition-check`);
      expect(unauthAutoPost.status).toBe(403);
      expect(unauthAutoGet.status).toBe(403);

      // B. Unsafe logoUrl blocked on PUT /api/settings
      const badLogo = await httpJson(`${srv.baseUrl}/api/settings`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ logoUrl: 'javascript:alert(1)' }),
      });
      expect(badLogo.status).toBe(400);

      // C. Unauthenticated loyalty calls must return 401
      expect((await httpJson(`${srv.baseUrl}/api/loyalty/ledger?customerId=${custA.id}`)).status).toBe(401);
      expect((await httpJson(`${srv.baseUrl}/api/loyalty/redemptions?customerId=${custA.id}`)).status).toBe(401);
      expect((await httpJson(`${srv.baseUrl}/api/loyalty/referrals?phone=${custA.phone}`)).status).toBe(401);
      expect(
        (
          await httpJson(`${srv.baseUrl}/api/loyalty/redemptions`, {
            method: 'POST',
            body: JSON.stringify({ rewardId: 'rew-b1-test', customerId: custA.id }),
          })
        ).status
      ).toBe(401);
      expect(
        (
          await httpJson(`${srv.baseUrl}/api/loyalty/referrals`, {
            method: 'POST',
            body: JSON.stringify({ referrerCode: 'TOP-A001', referredPhone: '779001122' }),
          })
        ).status
      ).toBe(401);

      // D. Customer A verifies via public tracking and receives signed customerToken (public tracking unaffected!)
      const trackByPhoneRes = await httpJson(`${srv.baseUrl}/api/track/by-phone`, {
        method: 'POST',
        body: JSON.stringify({ phone: custA.phone }),
      });
      expect(trackByPhoneRes.status).toBe(200);
      expect(trackByPhoneRes.json?.success).toBe(true);
      expect(trackByPhoneRes.json?.customerToken).toMatch(/^c1\./);
      const custAToken = trackByPhoneRes.json.customerToken;

      // E. Customer A can read ONLY their own loyalty ledger, redemptions, referrals & redeem rewards
      const ownLedger = await httpJson(`${srv.baseUrl}/api/loyalty/ledger`, {
        headers: { 'x-customer-token': custAToken },
      });
      expect(ownLedger.status).toBe(200);
      expect(Array.isArray(ownLedger.json)).toBe(true);
      expect(ownLedger.json.some((e: any) => e.customerId === custA.id)).toBe(true);
      expect(ownLedger.json.some((e: any) => e.customerId === custB.id)).toBe(false);

      // Cross-customer ledger query -> 403
      const crossLedger = await httpJson(
        `${srv.baseUrl}/api/loyalty/ledger?customerId=${custB.id}`,
        { headers: { 'x-customer-token': custAToken } }
      );
      expect(crossLedger.status).toBe(403);

      // Cross-customer redemption attempt -> 403
      const crossRedeem = await httpJson(`${srv.baseUrl}/api/loyalty/redemptions`, {
        method: 'POST',
        headers: { 'x-customer-token': custAToken },
        body: JSON.stringify({ rewardId: 'rew-b1-test', customerId: custB.id }),
      });
      expect(crossRedeem.status).toBe(403);

      // Legitimate self redemption -> 201, server enforces real 150 cost even if client tries pointsSpent: 0
      const okRedeem = await httpJson(`${srv.baseUrl}/api/loyalty/redemptions`, {
        method: 'POST',
        headers: { 'x-customer-token': custAToken },
        body: JSON.stringify({ rewardId: 'rew-b1-test', customerId: custA.id, pointsSpent: 0 }),
      });
      expect(okRedeem.status).toBe(201);
      expect(okRedeem.json?.pointsSpent).toBe(150);
      expect(okRedeem.json?.customerId).toBe(custA.id);

      // Legitimate referral registration -> 201; cross-customer referral spoofing -> 403
      const crossRef = await httpJson(`${srv.baseUrl}/api/loyalty/referrals`, {
        method: 'POST',
        headers: { 'x-customer-token': custAToken },
        body: JSON.stringify({ referrerCode: 'TOP-B002', referredPhone: '775554433' }),
      });
      expect(crossRef.status).toBe(403);

      const okRef = await httpJson(`${srv.baseUrl}/api/loyalty/referrals`, {
        method: 'POST',
        headers: { 'x-customer-token': custAToken },
        body: JSON.stringify({
          referrerCode: 'TOP-A001',
          referredPhone: '775554433',
          referredName: 'صديق أ',
        }),
      });
      expect(okRef.status).toBe(201);
    } finally {
      await stopTestServer(srv.server);
    }
  });

  it('4. Hardens AI Chat (ignores spoofed client settings, bounds payload) and enforces cold-start persistent rate limiting', async () => {
    delete process.env.GEMINI_API_KEY; // Deterministic fast offline engine in unit test (no outbound Gemini latency)
    process.env.DARP_SESSION_SECRET = 'b1-rate-limit-secret-32-chars-minimum';
    process.env.AI_RATE_LIMIT_MAX = '4';
    process.env.AUTH_LOGIN_RATE_LIMIT_MAX = '3';

    const srv1 = await startTestServer(dbPath);
    let capturedRateCookie = '';

    try {
      // Spoofed client settings phone must be ignored in favor of server settings (1/4)
      const aiRes = await httpJson(`${srv1.baseUrl}/api/ai/chat`, {
        method: 'POST',
        body: JSON.stringify({
          message: 'ما هي أرقام التواصل مع خدمة العملاء؟',
          settings: {
            whatsappNumber: '999999999-SPOOFED',
            supportPhone: '888888888-SPOOFED',
          },
        }),
      });
      expect(aiRes.status).toBe(200);
      expect(aiRes.json?.reply).toBeTruthy();
      expect(aiRes.json.reply).not.toContain('999999999-SPOOFED');
      expect(aiRes.json.reply).not.toContain('888888888-SPOOFED');

      const rlCookie = aiRes.setCookie.find((c) => c.startsWith('_darp_rl='));
      expect(rlCookie).toBeTruthy();
      capturedRateCookie = rlCookie!.split(';')[0];

      // Oversized message rejected -> 400 (still counted toward rate limit 2/4)
      const tooLong = await httpJson(`${srv1.baseUrl}/api/ai/chat`, {
        method: 'POST',
        headers: { Cookie: capturedRateCookie },
        body: JSON.stringify({ message: 'أ'.repeat(1600) }),
      });
      capturedRateCookie = (tooLong.setCookie.find((c) => c.startsWith('_darp_rl=')) || capturedRateCookie).split(';')[0];
      expect(tooLong.status).toBe(400);

      // Consume remaining AI quota (3/4, 4/4)
      const ai2 = await httpJson(`${srv1.baseUrl}/api/ai/chat`, {
        method: 'POST',
        headers: { Cookie: capturedRateCookie },
        body: JSON.stringify({ message: 'مدة الشحن الجوي' }),
      });
      capturedRateCookie = (ai2.setCookie.find((c) => c.startsWith('_darp_rl=')) || capturedRateCookie).split(';')[0];
      expect(ai2.status).toBe(200);

      const ai3 = await httpJson(`${srv1.baseUrl}/api/ai/chat`, {
        method: 'POST',
        headers: { Cookie: capturedRateCookie },
        body: JSON.stringify({ message: 'التخليص الجمركي' }),
      });
      capturedRateCookie = (ai3.setCookie.find((c) => c.startsWith('_darp_rl=')) || capturedRateCookie).split(';')[0];
      expect(ai3.status).toBe(200);

      // 5th request exceeds AI_RATE_LIMIT_MAX=4 -> 429
      const ai4 = await httpJson(`${srv1.baseUrl}/api/ai/chat`, {
        method: 'POST',
        headers: { Cookie: capturedRateCookie },
        body: JSON.stringify({ message: 'رسالة إضافية' }),
      });
      expect(ai4.status).toBe(429);
    } finally {
      await stopTestServer(srv1.server);
    }

    // Simulate brand-new cold start with cleared in-memory buckets!
    // The signed _darp_rl cookie still prevents bypass across serverless instances.
    resetTrackingRateLimiter();
    const srv2 = await startTestServer(dbPath);
    try {
      const coldBypassAttempt = await httpJson(`${srv2.baseUrl}/api/ai/chat`, {
        method: 'POST',
        headers: { Cookie: capturedRateCookie },
        body: JSON.stringify({ message: 'محاولة تجاوز بعد cold start' }),
      });
      expect(coldBypassAttempt.status).toBe(429);

      // Brute-force login rate limit returns 429 after 3 failed attempts
      for (let i = 0; i < 3; i++) {
        const res = await httpJson(`${srv2.baseUrl}/api/auth/login`, {
          method: 'POST',
          body: JSON.stringify({ email: 'test-admin@darp.local', password: 'wrong' }),
        });
        expect(res.status).toBe(401);
      }
      const bruteBlocked = await httpJson(`${srv2.baseUrl}/api/auth/login`, {
        method: 'POST',
        body: JSON.stringify({ email: 'test-admin@darp.local', password: 'wrong' }),
      });
      expect(bruteBlocked.status).toBe(429);
    } finally {
      await stopTestServer(srv2.server);
    }
  });

  it('5. Verifies zero hardcoded admin passwords, emails, or secret storage helpers exist anywhere in src/ or server/', () => {
    const srcDir = path.join(process.cwd(), 'src');
    const serverDir = path.join(process.cwd(), 'server');
    const forbiddenPatterns = [
      ['masnaa', 'masnaa'].join(''),
      ['mmjly099', '@gmail.com'].join(''),
      'admin123',
      'getAdminCredentials',
      'saveAdminCredentials',
      'topstore_admin_credentials_v1',
      'topstore-token-',
      'LEGACY_TRANSITION_SCRYPT_HASH',
    ];

    const walk = (dir: string): string[] => {
      if (!fs.existsSync(dir)) return [];
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      const files: string[] = [];
      for (const e of entries) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) {
          files.push(...walk(full));
        } else if (/\.(ts|tsx|js|jsx)$/.test(e.name)) {
          files.push(full);
        }
      }
      return files;
    };

    const codeFiles = [
      ...walk(srcDir),
      ...walk(serverDir),
      path.join(process.cwd(), 'server.ts'),
      path.join(process.cwd(), '.env.example'),
    ];
    expect(codeFiles.length).toBeGreaterThan(10);

    for (const file of codeFiles) {
      const content = fs.readFileSync(file, 'utf8');
      const isStorageCleanup = file.endsWith(path.join('src', 'services', 'storage.ts'));
      const sanitized = isStorageCleanup
        ? content.replace("localStorage.removeItem('topstore_admin_credentials_v1');", '')
        : content;
      for (const pattern of forbiddenPatterns) {
        expect(
          sanitized.includes(pattern),
          `Found forbidden pattern "${pattern}" in ${path.relative(process.cwd(), file)}`
        ).toBe(false);
      }
    }
  });
});
