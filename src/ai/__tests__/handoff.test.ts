import { describe, expect, it, jest } from '@jest/globals';

import { deliverImport, isSheetListening, listenForImports, takeImport } from '@/ai/handoff';

describe('import hand-off', () => {
  it('hands a plan that arrived before the sheet opened over as soon as it listens', () => {
    deliverImport({ kind: 'plan', text: '{}' });
    const onImport = jest.fn(() => expect(takeImport()).toEqual({ kind: 'plan', text: '{}' }));

    const stop = listenForImports(onImport);

    expect(onImport).toHaveBeenCalledTimes(1);
    expect(takeImport()).toBeNull();
    stop();
  });

  it('tells the open sheet about a new plan, and stops when it closes', () => {
    const onImport = jest.fn();
    const stop = listenForImports(onImport);
    expect(isSheetListening()).toBe(true);

    deliverImport({ kind: 'cancelled' });
    expect(onImport).toHaveBeenCalledTimes(1);

    stop();
    expect(isSheetListening()).toBe(false);
    deliverImport({ kind: 'cancelled' });
    expect(onImport).toHaveBeenCalledTimes(1);
    takeImport();
  });
});
