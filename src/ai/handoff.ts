import type { ImportPayload } from '@/ai/shortcut';

/**
 * Carries a plan from the `import-plan` deep link to the New block sheet. It lives in memory: if
 * the app restarted while ChatGPT worked, the sheet opens fresh and picks the plan up on mount.
 */
let pending: ImportPayload | null = null;
let listener: (() => void) | null = null;

export const deliverImport = (payload: ImportPayload) => {
  pending = payload;
  listener?.();
};

export const takeImport = () => {
  const payload = pending;
  pending = null;
  return payload;
};

/**
 * Only the open sheet listens; the deep link opens one when none is listening. A plan that arrived
 * before the sheet opened is handed over as soon as it listens.
 */
export const listenForImports = (onImport: () => void) => {
  listener = onImport;
  if (pending) onImport();
  return () => {
    if (listener === onImport) listener = null;
  };
};

export const isSheetListening = () => listener !== null;
