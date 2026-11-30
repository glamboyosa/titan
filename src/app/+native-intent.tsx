/**
 * In a Titan build on Android, Strava's sign-in redirect (`titan://localhost/strava?code=…`) also
 * opens the app as a deep link. The browser session reads the code from it; the router only needs
 * to land on Settings instead of an unmatched route.
 */
export const redirectSystemPath = ({ path }: { path: string; initial: boolean }) =>
  path.includes('localhost/strava') ? '/settings' : path;
