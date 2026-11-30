/** Whole kilograms with thousands separators: 48320 → "48,320". */
export const formatKg = (kg: number) => Math.round(kg).toLocaleString('en-US');

/** One decimal at most, for single weights and e1RMs: 146.666 → "146.7", 22 → "22". */
export const formatWeight = (kg: number) => String(Math.round(kg * 10) / 10);

/** A whole count with thousands separators: 9120 → "9,120". */
export const formatCount = (count: number) => Math.round(count).toLocaleString('en-US');
