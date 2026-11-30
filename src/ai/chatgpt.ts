import { blockSchema, buildInput, instructions, readBlock, type BlockDates, type BlockRequest } from '@/ai/block-prompt';
import type { BlockDraft } from '@/ai/validate-block';

/**
 * The same prompt the API gets, for the ChatGPT app. ChatGPT has no structured output here, so the
 * prompt carries the JSON Schema and asks for nothing but the JSON.
 */
export const chatGPTPrompt = (request: BlockRequest) =>
  `${instructions}

${buildInput(request)}

Reply with one JSON object and nothing else, in a single \`\`\`json code block so it is easy to copy. It must match this JSON Schema exactly, with every property present:
${JSON.stringify(blockSchema)}`;

/**
 * Opens a new ChatGPT chat with the prompt filled in. OpenAI documents no prefill link; `?q=` on
 * chatgpt.com is the format reported on OpenAI's community forum. On a phone the https link opens
 * the ChatGPT app when it is installed and chatgpt.com in the browser otherwise.
 */
export const chatGPTUrl = (request: BlockRequest) => `https://chatgpt.com/?q=${encodeURIComponent(chatGPTPrompt(request))}`;

/** The block is one object, so its JSON runs from the first `{` to the last `}`, fenced or not. */
const sliceObject = (text: string) => {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  return start === -1 || end < start ? text : text.slice(start, end + 1);
};

/**
 * Reads a block pasted or sent back from ChatGPT: the bare JSON, or JSON inside a code fence with
 * text around it.
 */
export const parsePastedBlock = (text: string, dates: BlockDates | null): BlockDraft => {
  if (text.trim() === '') throw new Error('Paste the JSON ChatGPT replied with');
  return readBlock(sliceObject(text), dates, 'ChatGPT');
};

/**
 * Whether clipboard text is worth offering as a plan: JSON with a block's phases and sessions.
 * It stays quiet about anything else, including the prompt Titan copied, whose schema is JSON too.
 */
export const looksLikePlan = (text: string) => {
  try {
    const parsed: unknown = JSON.parse(sliceObject(text));
    return (
      typeof parsed === 'object' &&
      parsed !== null &&
      Array.isArray((parsed as Record<string, unknown>).phases) &&
      Array.isArray((parsed as Record<string, unknown>).sessions)
    );
  } catch {
    return false;
  }
};
