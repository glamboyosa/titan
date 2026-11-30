import { describe, expect, it } from '@jest/globals';

import { parseImportParams, shortcutName, shortcutUrl } from '@/ai/shortcut';

describe('shortcutUrl', () => {
  it('runs the Shortcut with the prompt and asks for the reply back', () => {
    const url = new URL(shortcutUrl('Plan 8 weeks & keep runs', 'titan://import-plan'));
    expect(url.protocol + url.host + url.pathname).toBe('shortcuts:x-callback-url/run-shortcut');
    expect(url.searchParams.get('name')).toBe(shortcutName);
    expect(url.searchParams.get('input')).toBe('text');
    expect(url.searchParams.get('text')).toBe('Plan 8 weeks & keep runs');
    expect(url.searchParams.get('x-success')).toBe('titan://import-plan');
    expect(url.searchParams.get('x-cancel')).toBe('titan://import-plan?cancelled=1');
    expect(url.searchParams.get('x-error')).toBe('titan://import-plan');
    expect(url.toString()).not.toContain('+');
  });
});

describe('parseImportParams', () => {
  it("reads the Shortcut's output from result", () => {
    expect(parseImportParams({ result: '{"name":"A"}' })).toEqual({ kind: 'plan', text: '{"name":"A"}' });
  });

  it('takes the first value when a parameter repeats', () => {
    expect(parseImportParams({ result: ['one', 'two'] })).toEqual({ kind: 'plan', text: 'one' });
  });

  it('passes on the error Shortcuts reports', () => {
    expect(parseImportParams({ errorMessage: 'ChatGPT is not signed in' })).toEqual({
      kind: 'error',
      message: 'ChatGPT is not signed in',
    });
  });

  it('notices a cancelled Shortcut', () => {
    expect(parseImportParams({ cancelled: '1' })).toEqual({ kind: 'cancelled' });
  });

  it('treats an empty reply as an error rather than a plan', () => {
    expect(parseImportParams({ result: '  ' })).toEqual({ kind: 'error', message: 'The Shortcut sent nothing back' });
    expect(parseImportParams({})).toEqual({ kind: 'error', message: 'The Shortcut sent nothing back' });
  });
});
