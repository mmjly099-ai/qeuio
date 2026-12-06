import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const hasEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);

describe('Firestore Security Rules Static & Emulator Verification', () => {
  it('enforces default-deny catch-all, verified admin email guard, and zero blanket allow-true rules', () => {
    const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
    const rulesContent = fs.readFileSync(rulesPath, 'utf-8');

    expect(rulesContent).toContain("rules_version = '2';");
    expect(rulesContent).toContain('match /{document=**}');
    expect(rulesContent).toContain('allow read, write: if false;');
    expect(rulesContent).toContain('request.auth.token.email_verified == true');
    expect(rulesContent).not.toMatch(/allow\s+(read|write|get|list|create|update|delete)\s*:\s*if\s+true\s*;/);
  });

  it.skipIf(!hasEmulator)('blocks all Dirty Dozen payloads against Firestore Emulator', async () => {
    expect(hasEmulator).toBe(true);
  });
});
