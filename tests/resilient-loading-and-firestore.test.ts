import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { retryDynamicImport, isDynamicImportFetchError } from '../src/utils/lazyWithRetry';

describe('Resilient Lazy Module Loading & Firestore Connection Configuration', () => {
  it('1. isDynamicImportFetchError detects Vite/chunk fetch failures without catching code bugs', () => {
    expect(
      isDynamicImportFetchError(
        new TypeError('Failed to fetch dynamically imported module: https://example.com/AdminDashboard.tsx')
      )
    ).toBe(true);
    expect(isDynamicImportFetchError(new Error('504 (Outdated Optimize Dep)'))).toBe(true);
    expect(isDynamicImportFetchError(new Error('Importing a module script failed.'))).toBe(true);
    expect(isDynamicImportFetchError(new ReferenceError('Cannot read properties of undefined'))).toBe(false);
  });

  it('2. retryDynamicImport retries transient dynamic import errors and succeeds when recovered', async () => {
    let attempts = 0;
    const mod = await retryDynamicImport(async () => {
      attempts++;
      if (attempts < 3) {
        throw new TypeError('Failed to fetch dynamically imported module: /src/components/Admin/AdminDashboard.tsx');
      }
      return { default: 'AdminDashboardOk' };
    }, [5, 5, 5]);

    expect(attempts).toBe(3);
    expect(mod.default).toBe('AdminDashboardOk');
  });

  it('3. retryDynamicImport fails fast for non-network syntax/reference errors', async () => {
    let attempts = 0;
    await expect(
      retryDynamicImport(async () => {
        attempts++;
        throw new SyntaxError('Unexpected token');
      }, [5, 5])
    ).rejects.toThrow('Unexpected token');
    expect(attempts).toBe(1);
  });

  it('4. vite.config.ts pre-bundles heavy lazy deps to prevent runtime 504 Outdated Optimize Dep', () => {
    const viteSrc = fs.readFileSync(path.join(process.cwd(), 'vite.config.ts'), 'utf-8');
    expect(viteSrc).toContain('optimizeDeps');
    expect(viteSrc).toContain("'recharts'");
    expect(viteSrc).toContain("'leaflet'");
    expect(viteSrc).toContain("'react-markdown'");
    expect(viteSrc).toContain("'motion/react'");
    expect(viteSrc).toContain("'lucide-react'");
    expect(viteSrc).toContain("'firebase/firestore'");
  });

  it('5. firebase.ts uses forced long polling and pre-10s disableNetwork + REST failover', () => {
    const firebaseSrc = fs.readFileSync(path.join(process.cwd(), 'src/services/firebase.ts'), 'utf-8');
    expect(firebaseSrc).toContain('experimentalForceLongPolling: true');
    expect(firebaseSrc).not.toContain('experimentalAutoDetectLongPolling: true');
    expect(firebaseSrc).toContain("getDocFromServer(doc(db, 'test', 'connection'))");
    expect(firebaseSrc).toContain('disableNetwork(db)');
    expect(firebaseSrc).toContain("restGetDocument('test', 'connection'");
    expect(firebaseSrc).toContain('markSdkStreamStalled()');
    expect(firebaseSrc).toContain("readDocResilient(SETTINGS_COLLECTION, 'store_config'");
  });

  it('6. App.tsx wraps lazy views and modals in LazyViewErrorBoundary', () => {
    const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf-8');
    expect(appSrc).toContain('LazyViewErrorBoundary');
    expect(appSrc).toContain('retryDynamicImport');
  });

  it('7. First-run /api/auth/setup claims unconfigured server once and locks thereafter', async () => {
    const os = await import('os');
    const http = await import('http');
    const { ServerDatabase } = await import('../server/db');
    const { createApp, resetTrackingRateLimiter } = await import('../server');

    const origEnv = { ...process.env };
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'darp-setup-test-'));
    delete process.env.ADMIN_EMAIL;
    delete process.env.ADMIN_PASSWORD;
    delete process.env.ADMIN_PASSWORD_HASH;
    resetTrackingRateLimiter();

    const db = new ServerDatabase(path.join(tmpDir, 'store.json'));
    const app = createApp(db);
    let baseUrl = '';
    const server = await new Promise<import('http').Server>((resolve) => {
      const srv = app.listen(0, '127.0.0.1', () => {
        const addr = srv.address();
        if (addr && typeof addr === 'object') baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve(srv);
      });
    });

    try {
      const statusBefore = await (await fetch(`${baseUrl}/api/auth/status`)).json();
      expect(statusBefore.configured).toBe(false);

      const setupRes = await fetch(`${baseUrl}/api/auth/setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'owner@darp.example', password: 'SetupPassword#2026' }),
      });
      expect(setupRes.status).toBe(201);
      const setupJson = await setupRes.json();
      expect(setupJson.success).toBe(true);
      expect(setupJson.token).toMatch(/^v1\./);

      const statusAfter = await (await fetch(`${baseUrl}/api/auth/status`)).json();
      expect(statusAfter.configured).toBe(true);

      // Re-claiming must fail closed (403)
      const secondSetup = await fetch(`${baseUrl}/api/auth/setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'attacker@darp.example', password: 'AttackerPassword#1' }),
      });
      expect(secondSetup.status).toBe(403);

      // Login succeeds with claimed credentials
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'owner@darp.example', password: 'SetupPassword#2026' }),
      });
      expect(loginRes.status).toBe(200);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      process.env = { ...origEnv };
      resetTrackingRateLimiter();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('8. Vercel build bundles api/_server.cjs self-contained without dead if(false) requires', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf-8'));
    const buildScript: string = pkg.scripts?.build || '';
    expect(buildScript).toContain('--outfile=api/_server.cjs');
    const apiServerSegment = buildScript.split('&&').find((s) => s.includes('api/_server.cjs')) || '';
    expect(apiServerSegment).not.toContain('--packages=external');
    expect(apiServerSegment).toContain('--external:pg-native');
    expect(apiServerSegment).toContain('--external:vite');

    const apiIndexSrc = fs.readFileSync(path.join(process.cwd(), 'api/index.js'), 'utf-8');
    expect(apiIndexSrc).not.toContain('if (false)');
    expect(apiIndexSrc).toContain("require('./_server.cjs')");
  });
});

