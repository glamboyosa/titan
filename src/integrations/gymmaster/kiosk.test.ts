import { parseKioskCode } from '@/integrations/gymmaster';

describe('parseKioskCode', () => {
  it('reads the door and token from the door screen QR', () => {
    expect(parseKioskCode('gymmaster://checkin/ZG9vci80NS90b2tlbi83NjA3Njk=')).toEqual({ door: '45', token: '760769' });
  });

  it('ignores anything that is not a GymMaster check-in link', () => {
    expect(parseKioskCode('https://example.com')).toBeNull();
    expect(parseKioskCode(`gymmaster://checkin/${btoa('something else')}`)).toBeNull();
  });
});
