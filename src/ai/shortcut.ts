/**
 * The iPhone Shortcut path: Titan runs a Shortcut the user built once, which asks ChatGPT and
 * hands the reply back. Apple's x-callback-url form appends the Shortcut's text output to
 * `x-success` as `result`, an error to `x-error` as `errorMessage`, and nothing to `x-cancel`
 * (support.apple.com/guide/shortcuts/use-x-callback-url-apdcd7f20a6f/ios).
 */
export const shortcutName = 'Titan Plan';

/**
 * `returnUrl` comes from `Linking.createURL`, so it is `titan://` in a build and `exp://` in Expo
 * Go; neither carries a query of its own.
 */
export const shortcutUrl = (prompt: string, returnUrl: string) => {
  const query = new URLSearchParams({
    name: shortcutName,
    input: 'text',
    text: prompt,
    'x-success': returnUrl,
    'x-cancel': `${returnUrl}?cancelled=1`,
    'x-error': returnUrl,
  });
  // URLSearchParams writes spaces as `+`; Shortcuts documents %20.
  return `shortcuts://x-callback-url/run-shortcut?${query.toString().replace(/\+/g, '%20')}`;
};

export type ImportPayload = { kind: 'plan'; text: string } | { kind: 'error'; message: string } | { kind: 'cancelled' };

type RouteParams = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** Reads the `import-plan` deep link. Expo Router has already decoded the values. */
export const parseImportParams = (params: RouteParams): ImportPayload => {
  const text = first(params.result);
  if (text !== undefined && text.trim() !== '') return { kind: 'plan', text };
  const message = first(params.errorMessage);
  if (message !== undefined) return { kind: 'error', message: message.trim() || 'The Shortcut stopped' };
  if (first(params.cancelled) !== undefined) return { kind: 'cancelled' };
  return { kind: 'error', message: 'The Shortcut sent nothing back' };
};
