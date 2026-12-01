import { describe, expect, it, jest } from '@jest/globals';

import { requestSiteSync } from '@/hooks/use-site-sync';

jest.mock('@/integrations/site', () => ({ syncWithSite: jest.fn() }));
jest.mock('@/hooks/use-sync', () => ({ notifyHistoryChanged: jest.fn(), syncSettled: async () => undefined }));
jest.mock('@/integrations/sync-log', () => ({ logSync: jest.fn() }));

describe('requestSiteSync', () => {
  it('runs one sync at a time and runs once more for requests made meanwhile', async () => {
    const order: string[] = [];
    let release!: () => void;
    const first = jest.fn(
      () =>
        new Promise<boolean>((resolve) => {
          order.push('first start');
          release = () => {
            order.push('first end');
            resolve(false);
          };
        }),
    );

    const running = requestSiteSync(first);
    await Promise.resolve();
    // Two requests while the first runs queue a single extra run, not two overlapping uploads.
    expect(await requestSiteSync(first)).toBeUndefined();
    expect(await requestSiteSync(first)).toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, 0));
    release();
    await new Promise((resolve) => setTimeout(resolve, 0));
    release();

    expect(await running).toBeNull();
    expect(order).toEqual(['first start', 'first end', 'first start', 'first end']);
  });

  it('reports a failure without throwing, so logging a set never waits on the website', async () => {
    expect(await requestSiteSync(async () => Promise.reject(new Error('offline')))).toBe('offline');
  });
});
