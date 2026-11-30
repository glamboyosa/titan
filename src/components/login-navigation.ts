// Schemes the sheet loads itself. Anything else (strava://, intent://, itms-apps://) would hand
// the sign-in off to another app, which then sends its result somewhere the sheet can't see.
const webSchemes = ['http:', 'https:', 'about:', 'data:', 'blob:'];

/**
 * Decides what the login sheet does with a navigation before it starts loading: stop it because
 * `capture` took what it needed from the URL, stop it because it leaves for another app, or load it.
 */
export const decideNavigation = (url: string, capture: (url: string) => boolean) => {
  if (capture(url)) return 'captured';
  const scheme = url.slice(0, url.indexOf(':') + 1).toLowerCase();
  return webSchemes.includes(scheme) ? 'load' : 'blocked';
};
