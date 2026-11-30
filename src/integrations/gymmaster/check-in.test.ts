import { describe, expect, it, jest } from '@jest/globals';

import {
  forgetCheckInCode,
  loadCheckInCode,
  readCheckInPayload,
  saveCheckInCode,
} from '@/integrations/gymmaster/check-in';
import { setItemAsync } from '@/integrations/secure-storage';

jest.mock('@/integrations/secure-storage', () => {
  const memory = new Map<string, string>();
  return {
    getItemAsync: async (key: string) => memory.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => void memory.set(key, value),
    deleteItemAsync: async (key: string) => void memory.delete(key),
  };
});

describe('readCheckInPayload', () => {
  it('takes the first QR code’s text exactly as scanned', () => {
    const results = [
      { type: 'code128', data: '12345' },
      { type: 'qr', data: ' TEST-MEMBER-130 ' },
      { type: 'qr', data: 'second' },
    ];
    expect(readCheckInPayload(results)).toBe(' TEST-MEMBER-130 ');
  });

  it('accepts the platform name iOS reports for QR codes', () => {
    expect(readCheckInPayload([{ type: 'org.iso.QRCode', data: 'TEST-130' }])).toBe('TEST-130');
  });

  it('finds nothing when the image has no QR code with content', () => {
    expect(readCheckInPayload([])).toBeNull();
    expect(readCheckInPayload([{ type: 'qr', data: '' }, { type: 'ean13', data: '4006381333931' }])).toBeNull();
  });
});

describe('check-in code storage', () => {
  it('keeps the scanned code across loads and forgets it on request', async () => {
    expect(await loadCheckInCode()).toBeNull();

    const saved = await saveCheckInCode('TEST-130', new Date('2026-11-30T10:00:00Z'));
    expect(saved).toEqual({ payload: 'TEST-130', savedAt: '2026-11-30T10:00:00.000Z' });
    expect(await loadCheckInCode()).toEqual(saved);

    await saveCheckInCode('TEST-131', new Date('2026-12-01T10:00:00Z'));
    expect((await loadCheckInCode())?.payload).toBe('TEST-131');

    await forgetCheckInCode();
    expect(await loadCheckInCode()).toBeNull();
  });

  it('rejects a stored value that is not a check-in code', async () => {
    await setItemAsync('gymmaster.checkin', JSON.stringify({ payload: '' }));
    await expect(loadCheckInCode()).rejects.toThrow('unexpected shape');
  });
});
