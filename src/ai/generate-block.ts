import { blockSchema, buildInput, instructions, readBlock, type BlockRequest } from '@/ai/block-prompt';
import { getOpenAIKey } from '@/ai/openai-key';
import type { BlockDraft } from '@/ai/validate-block';

// OpenAI's flagship model when issue 8 was built (developers.openai.com/api/docs/models, Nov 2026).
const model = 'gpt-6.2-astra';
const responsesUrl = 'https://api.openai.com/v1/responses';

type ResponseContent = { type: string; text?: string; refusal?: string };
type ResponseBody = {
  status?: string;
  error?: { message?: string } | null;
  output?: { type: string; content?: ResponseContent[] }[];
};

const readOutput = (body: ResponseBody) => {
  const parts = (body.output ?? []).flatMap((item) => (item.type === 'message' ? (item.content ?? []) : []));
  const refusal = parts.find((part) => part.type === 'refusal');
  if (refusal) throw new Error(`OpenAI declined: ${refusal.refusal ?? 'no reason given'}`);
  if (body.status !== 'completed') throw new Error('OpenAI stopped before finishing the block');
  const output = parts.find((part) => part.type === 'output_text')?.text;
  if (output === undefined) throw new Error('OpenAI returned no block');
  return output;
};

/** Asks OpenAI for a block through the API and checks it with `readBlock`. */
export const generateBlock = async (blockRequest: BlockRequest): Promise<BlockDraft> => {
  const apiKey = await getOpenAIKey();
  if (!apiKey) throw new Error('No OpenAI key. Add one in Settings.');

  let response: Response;
  try {
    response = await fetch(responsesUrl, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        instructions,
        input: buildInput(blockRequest),
        text: { format: { type: 'json_schema', name: 'block', schema: blockSchema, strict: true } },
      }),
    });
  } catch {
    throw new Error("Couldn't reach OpenAI. Check your connection.");
  }

  if (!response.ok) {
    // Gateway errors can come back as HTML, so the body is only a bonus here.
    const failure = (await response.json().catch(() => null)) as ResponseBody | null;
    const detail = failure?.error?.message;
    throw new Error(`OpenAI returned ${response.status}${detail ? `: ${detail}` : ''}`);
  }

  return readBlock(readOutput((await response.json()) as ResponseBody), blockRequest, 'OpenAI');
};
