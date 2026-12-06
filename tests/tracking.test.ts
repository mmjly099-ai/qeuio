import { describe, it, expect } from 'vitest';
import {
  cleanPhoneNumber,
  cleanTrackingNumber,
  isPhoneMatching,
  isTrackingMatching,
} from '../src/services/api';

describe('Phone Number Normalization & Matching', () => {
  it('correctly cleans local Yemen phone numbers', () => {
    expect(cleanPhoneNumber('771234567')).toBe('771234567');
    expect(cleanPhoneNumber('0771234567')).toBe('771234567');
    expect(cleanPhoneNumber('00967771234567')).toBe('771234567');
    expect(cleanPhoneNumber('+967 771 234 567')).toBe('771234567');
    expect(cleanPhoneNumber('967-771-234-567')).toBe('771234567');
  });

  it('converts Arabic-Indic numerals to standard digits', () => {
    expect(cleanPhoneNumber('٠٧٧١٢٣٤٥٦٧')).toBe('771234567');
    expect(cleanPhoneNumber('٩٦٧٧٧١٢٣٤٥٦٧')).toBe('771234567');
  });

  it('cleans international numbers (Saudi Arabia, UAE)', () => {
    expect(cleanPhoneNumber('+966 50 123 4567')).toBe('501234567');
    expect(cleanPhoneNumber('00966501234567')).toBe('501234567');
    expect(cleanPhoneNumber('+971 50 987 6543')).toBe('509876543');
  });

  it('matches phone numbers across diverse input representations', () => {
    expect(isPhoneMatching('0771234567', '771234567')).toBe(true);
    expect(isPhoneMatching('+967 771234567', '771234567')).toBe(true);
    expect(isPhoneMatching('٠٧٧١٢٣٤٥٦٧', '+967-771-234-567')).toBe(true);
    expect(isPhoneMatching('0501234567', '+966501234567')).toBe(true);
  });

  it('rejects mismatched phone numbers', () => {
    expect(isPhoneMatching('771234567', '779999999')).toBe(false);
    expect(isPhoneMatching('', '771234567')).toBe(false);
    expect(isPhoneMatching('771234567', '')).toBe(false);
  });
});

describe('Tracking Number Normalization & Matching', () => {
  it('cleans tracking numbers removing hashes, spaces, and punctuation', () => {
    expect(cleanTrackingNumber('#TS-2026-001')).toBe('TS2026001');
    expect(cleanTrackingNumber(' ts-2026-001 ')).toBe('TS2026001');
    expect(cleanTrackingNumber('TS/2026/001')).toBe('TS2026001');
    expect(cleanTrackingNumber('TS_2026_001')).toBe('TS2026001');
  });

  it('handles Arabic digits in tracking numbers', () => {
    expect(cleanTrackingNumber('TS-٢٠٢٦-٠٠١')).toBe('TS2026001');
  });

  it('matches tracking numbers flexibly', () => {
    expect(isTrackingMatching('TS-2026-001', 'TS-2026-001')).toBe(true);
    expect(isTrackingMatching('TS-2026-001', 'ts-2026-001')).toBe(true);
    expect(isTrackingMatching('TS-2026-001', '#TS2026001')).toBe(true);
    expect(isTrackingMatching('TS-2026-001', '001')).toBe(true);
    expect(isTrackingMatching('TS-2026-2205', '2205')).toBe(true);
  });

  it('rejects completely different tracking numbers', () => {
    expect(isTrackingMatching('TS-2026-001', 'TS-2026-999')).toBe(false);
    expect(isTrackingMatching('TS-2026-001', '')).toBe(false);
  });
});
