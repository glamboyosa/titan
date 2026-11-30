import { deleteItemAsync, getItemAsync, setItemAsync } from '@/integrations/secure-storage';

/**
 * The gym's door QR, copied once from the official member app (see docs/spikes/gymmaster-qr.md).
 * The portal has no QR page, so the user scans a photo or screenshot of the app's code and Titan
 * keeps the decoded text in SecureStore. That lets it show the code offline at the door.
 */
export type CheckInCode = { payload: string; savedAt: string };

type ScanResult = { type: string; data: string };

const key = 'gymmaster.checkin';

/** Takes the first QR found in an image. Barcodes of other kinds are not the gym's check-in code. */
export const readCheckInPayload = (results: ScanResult[]) =>
  results.find((result) => result.type.toLowerCase().includes('qr') && result.data.length > 0)?.data ?? null;

const isCheckInCode = (value: unknown): value is CheckInCode => {
  const code = value as CheckInCode;
  return typeof code?.payload === 'string' && code.payload.length > 0 && typeof code.savedAt === 'string';
};

export const loadCheckInCode = async (): Promise<CheckInCode | null> => {
  const stored = await getItemAsync(key);
  if (stored === null) return null;
  const parsed: unknown = JSON.parse(stored);
  if (!isCheckInCode(parsed)) throw new Error('Stored check-in code has an unexpected shape');
  return parsed;
};

export const saveCheckInCode = async (payload: string, now = new Date()): Promise<CheckInCode> => {
  const code = { payload, savedAt: now.toISOString() };
  await setItemAsync(key, JSON.stringify(code));
  return code;
};

export const forgetCheckInCode = () => deleteItemAsync(key);
