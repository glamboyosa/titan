import { describe, expect, it } from '@jest/globals';

import { decideNavigation } from '@/components/login-navigation';
import { parseStravaRedirect } from '@/integrations/strava';

const stravaCapture = (url: string) => parseStravaRedirect(url) !== null;

describe('decideNavigation', () => {
  it('captures the Strava redirect so it never loads', () => {
    expect(decideNavigation('titan://localhost/strava?state=&code=abc&scope=read,activity:read_all', stravaCapture)).toBe(
      'captured',
    );
  });

  it.each(['strava://oauth/mobile/authorize?client_id=1', 'intent://oauth#Intent;scheme=strava;end', 'itms-apps://apps.apple.com/app/id426826309'])(
    'blocks %s, which would open another app',
    (url) => {
      expect(decideNavigation(url, stravaCapture)).toBe('blocked');
    },
  );

  it('loads a normal Strava page', () => {
    expect(decideNavigation('https://www.strava.com/oauth/authorize?client_id=1', stravaCapture)).toBe('load');
    expect(decideNavigation('HTTPS://www.strava.com/login', stravaCapture)).toBe('load');
  });

  it.each(['about:blank', 'data:text/html,<p>frame</p>', 'blob:https://www.strava.com/1234'])(
    'loads %s, which pages use for frames',
    (url) => {
      expect(decideNavigation(url, stravaCapture)).toBe('load');
    },
  );

  it('blocks a URL with no scheme', () => {
    expect(decideNavigation('www.strava.com', stravaCapture)).toBe('blocked');
  });

  it('captures before checking the scheme', () => {
    expect(decideNavigation('titan-callback://done', () => true)).toBe('captured');
  });

  it('never captures a lookalike of the redirect', () => {
    expect(decideNavigation('titan://localhost.evil.example/strava?code=abc&scope=activity:read_all', stravaCapture)).toBe(
      'blocked',
    );
    expect(decideNavigation('http://localhost/strava?code=abc&scope=activity:read_all', stravaCapture)).toBe('load');
    expect(decideNavigation('https://evil.example/?next=titan://localhost/strava?code=abc', stravaCapture)).toBe('load');
  });
});
