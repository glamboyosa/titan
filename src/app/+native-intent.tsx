/**
 * On Android the Strava OAuth redirect (`titan://localhost/strava?code=…`) also opens the app as a
 * deep link. expo-auth-session reads the code from it; the router only needs to land on Settings
 * instead of an unmatched route.
 */
export const redirectSystemPath = ({ path }: { path: string; initial: boolean }) =>
  path.includes('localhost/strava') ? '/settings' : path;
