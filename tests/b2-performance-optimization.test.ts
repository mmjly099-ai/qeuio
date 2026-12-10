import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { ServerDatabase } from '../server/db';
import * as stageEngine from '../src/utils/stageEngine';
import { DEFAULT_STAGE_CONFIG } from '../src/data/initialData';
import { LocalStore, initializeStorage } from '../src/services/storage';
import type { Shipment } from '../src/types';

function makeAutomaticShipment(id: string, trackingNumber: string): Shipment {
  const pastIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const stages = DEFAULT_STAGE_CONFIG.map((cfg) => ({
    stageNumber: cfg.stageNumber,
    stageName: cfg.stageName,
    icon: cfg.icon,
    status: cfg.stageNumber === 1 ? ('current' as const) : ('pending' as const),
    description: cfg.description,
    startedAt: cfg.stageNumber === 1 ? pastIso : null,
    completedAt: null,
    estimatedAt: cfg.stageNumber === 1 ? pastIso : new Date(Date.now() + 86400000).toISOString(),
    location: cfg.location,
    durationDays: cfg.durationDays,
  }));

  return {
    id,
    trackingNumber,
    customerId: 'cust-b2-001',
    customerName: 'عميل اختبار الأداء',
    phone: '777112233',
    origin: 'Shenzhen, China',
    destination: 'صنعاء، اليمن',
    currentStage: stages[0].stageName,
    currentStageNumber: 1,
    status: 'current',
    currentLocation: 'Shenzhen, China',
    createdAt: pastIso,
    updatedAt: pastIso,
    estimatedDelivery: new Date(Date.now() + 86400000 * 7).toISOString(),
    controlMode: 'automatic',
    stageStartedAt: pastIso,
    stageEstimatedAt: pastIso,
    stageDurationDays: 1,
    stages,
  } as Shipment;
}

describe('B2 Performance Optimization — Code Splitting, Storage & Read-Path Cooldown', () => {
  let tmpDir: string;
  let dbPath: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'darp-b2-perf-'));
    dbPath = path.join(tmpDir, 'store.json');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('1. ServerDatabase.autoEvaluateAllShipments uses 5s cooldown on repeated unforced reads while bypassing on force, explicit timestamp, and writes', () => {
    const db = new ServerDatabase(dbPath);
    const spy = vi.spyOn(stageEngine, 'evaluateAllShipments');

    // Initial read runs evaluation once
    db.getShipments();
    expect(spy).toHaveBeenCalledTimes(1);

    // Immediate repeated reads within 5s must skip redundant full evaluation
    db.getShipments();
    db.getShipmentById('ship-001');
    db.getCustomerScopedShipmentsByPhone('771234567');
    expect(spy).toHaveBeenCalledTimes(1);

    // Explicit force=true bypasses cooldown (used by 20s background scheduler & auto-transition endpoint)
    db.autoEvaluateAllShipments(undefined, true);
    expect(spy).toHaveBeenCalledTimes(2);

    // Explicit timestamp bypasses cooldown (used by deterministic stage progression tests)
    db.autoEvaluateAllShipments(Date.now() + 2000);
    expect(spy).toHaveBeenCalledTimes(3);

    // Write operations reset cooldown so the very next read evaluates immediately
    db.saveShipment(makeAutomaticShipment('ship-b2-test', 'TS-B2-9991'));
    db.getShipments();
    expect(spy).toHaveBeenCalledTimes(4);

    // Immediate repeat read after that is throttled again
    db.getShipments();
    expect(spy).toHaveBeenCalledTimes(4);

    // updateShipment resets cooldown
    db.updateShipment('ship-b2-test', { notes: 'ملاحظة محدثة' });
    db.getShipments();
    expect(spy).toHaveBeenCalledTimes(5);

    // updateSettings resets cooldown
    db.updateSettings({ announcement: 'إعلان محدث' });
    db.getShipments();
    expect(spy).toHaveBeenCalledTimes(6);
  });

  it('2. LocalStore.saveShipments skips redundant localStorage writes when serialized data is unchanged and purges legacy admin credentials', () => {
    const store = new Map<string, string>();
    let setItemCalls = 0;

    const mockStorage = {
      getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
      setItem: (key: string, val: string) => {
        setItemCalls++;
        store.set(key, String(val));
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => {
        store.clear();
      },
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      get length() {
        return store.size;
      },
    };

    Object.defineProperty(globalThis, 'window', {
      value: globalThis,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(globalThis, 'localStorage', {
      value: mockStorage,
      writable: true,
      configurable: true,
    });

    store.set('topstore_admin_credentials_v1', JSON.stringify({ email: 'legacy@example.com' }));
    initializeStorage();
    expect(store.has('topstore_admin_credentials_v1')).toBe(false);

    const list = LocalStore.getShipments();
    setItemCalls = 0;

    // First save writes if different or already equal; verify repeated save with same array triggers 0 setItem writes
    LocalStore.saveShipments(list);
    const afterFirstSave = setItemCalls;
    LocalStore.saveShipments(list);
    expect(setItemCalls).toBe(afterFirstSave);
  });

  it('3. App.tsx, AdminDashboard.tsx, and vite.config.ts preserve lazy code-splitting & PWA precache exclusions', () => {
    const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf-8');
    const adminSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/Admin/AdminDashboard.tsx'), 'utf-8');
    const viteSrc = fs.readFileSync(path.join(process.cwd(), 'vite.config.ts'), 'utf-8');

    // Heavy visitor views & admin dashboard must be React.lazy in App.tsx
    expect(appSrc).toContain('lazy(');
    expect(appSrc).toContain("import('./components/Admin/AdminDashboard')");
    expect(appSrc).toContain("import('./components/RouteMap')");
    expect(appSrc).toContain("import('./components/MyShipments/MyShipmentsView')");
    expect(appSrc).toContain("import('./components/AIAssistantModal')");
    expect(appSrc).toContain("document.visibilityState === 'hidden'");

    const normalizedAdminSrc = adminSrc.replace(/\s+/g, ' ');
    expect(normalizedAdminSrc).toContain("import('./ShipmentAnalyticsReports')");
    expect(normalizedAdminSrc).toContain("import('./ConsolidatedCustomersModal')");
    expect(normalizedAdminSrc).toMatch(/await import\(\s*'..\/..\/services\/firestoreBackup'/);
    expect(normalizedAdminSrc).toMatch(/await import\(\s*'..\/..\/services\/firestoreInvoiceCleanup'/);

    // Vite vendor chunk splitting & PWA globIgnores for oversized duplicated images
    expect(viteSrc).toContain("return 'vendor-firebase'");
    expect(viteSrc).toContain("return 'vendor-charts'");
    expect(viteSrc).toContain("return 'vendor-map'");
    expect(viteSrc).toContain("'**/logo-original.png'");
    expect(viteSrc).toContain("'**/icon.svg'");
  });
});
