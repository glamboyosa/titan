import { describe, expect, it } from '@jest/globals';

import { chatGPTPrompt, chatGPTUrl, looksLikePlan, parsePastedBlock } from '@/ai/chatgpt';
import { titanBuild } from '@/data/titan-build';

const { id: _id, ...seed } = titanBuild;
const request = { request: 'Bigger arms, keep my runs', startDate: titanBuild.startDate, weeks: titanBuild.weeks };
const json = JSON.stringify(seed, null, 2);

describe('chatGPTUrl', () => {
  it('prefills a new chat with the request, the dates and the schema', () => {
    const url = new URL(chatGPTUrl(request));
    expect(url.origin + url.pathname).toBe('https://chatgpt.com/');
    const prompt = url.searchParams.get('q');
    expect(prompt).toBe(chatGPTPrompt(request));
    expect(prompt).toContain('Bigger arms, keep my runs');
    expect(prompt).toContain('Start date: 2026-11-16');
    expect(prompt).toContain('"loading":{"type":"string","enum":["single","pair","unilateral"]}');
  });
});

describe('parsePastedBlock', () => {
  it('accepts the bare JSON', () => {
    expect(parsePastedBlock(json, request)).toEqual(seed);
  });

  it('accepts JSON in a ```json fence with text around it', () => {
    const reply = `Here is your block:\n\n\`\`\`json\n${json}\n\`\`\`\n\nGood luck!`;
    expect(parsePastedBlock(reply, request)).toEqual(seed);
  });

  it('accepts JSON in a fence with another language tag', () => {
    expect(parsePastedBlock(`\`\`\`jsonc\n${json}\n\`\`\``, request)).toEqual(seed);
  });

  it('rejects text that is not JSON', () => {
    expect(() => parsePastedBlock('Sure! Here is an 8-week plan…', request)).toThrow(
      'ChatGPT returned a block that is not valid JSON',
    );
  });

  it('rejects JSON that fails validation', () => {
    const broken = JSON.stringify({ ...seed, startDate: '2026-11-17' });
    expect(() => parsePastedBlock(broken, request)).toThrow("ChatGPT's block failed a check: startDate is not a Monday");
  });

  it('rejects a block for other dates than the sheet shows', () => {
    expect(() => parsePastedBlock(json, { ...request, weeks: 6 })).toThrow('instead of the dates asked for');
  });

  it('asks for a paste when the field is empty', () => {
    expect(() => parsePastedBlock('   ', request)).toThrow('Paste the JSON ChatGPT replied with');
  });
});

describe('parsePastedBlock without remembered dates', () => {
  it("keeps the plan's own dates when the app no longer knows what it asked for", () => {
    expect(parsePastedBlock(JSON.stringify({ ...seed, weeks: 8 }), null)).toEqual(seed);
  });
});

describe('looksLikePlan', () => {
  it.each([
    ['raw JSON', json],
    ['a ```json fence with text around it', `Here you go:\n\`\`\`json\n${json}\n\`\`\`\nEnjoy`],
  ])('spots a plan in %s', (_label, text) => {
    expect(looksLikePlan(text)).toBe(true);
  });

  it.each([
    ['the prompt Titan copied, whose schema is JSON', chatGPTPrompt(request)],
    ['plain text', 'Remember to buy oats'],
    ['a link', 'https://chatgpt.com/share/abc'],
    ['JSON that is not a plan', '{"weeks": 8}'],
    ['broken JSON', '{"phases": ['],
    ['nothing', ''],
  ])('ignores %s', (_label, text) => {
    expect(looksLikePlan(text)).toBe(false);
  });
});
