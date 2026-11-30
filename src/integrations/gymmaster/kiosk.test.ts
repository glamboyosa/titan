import { kioskAccepted, parseKioskCode } from '@/integrations/gymmaster';

describe('parseKioskCode', () => {
  it('reads the door and token from the door screen QR', () => {
    expect(parseKioskCode('gymmaster://checkin/ZG9vci80NS90b2tlbi83NjA3Njk=')).toEqual({ door: '45', token: '760769' });
  });

  it('ignores anything that is not a GymMaster check-in link', () => {
    expect(parseKioskCode('https://example.com')).toBeNull();
    expect(parseKioskCode(`gymmaster://checkin/${btoa('something else')}`)).toBeNull();
  });
});

describe('kioskAccepted', () => {
  it('takes a clean JSON reply as checked in', () => {
    expect(kioskAccepted(200, '{"result":"ok"}')).toBe(true);
  });

  it('counts an already-checked-in reply, whatever the status', () => {
    expect(kioskAccepted(200, '{"error":"Member already checked in"}')).toBe(true);
    expect(kioskAccepted(400, '{"error":"You have already checked in today"}')).toBe(true);
  });

  it('rejects errors, failed statuses and non-JSON pages', () => {
    expect(kioskAccepted(200, '{"error":"Invalid token"}')).toBe(false);
    expect(kioskAccepted(401, '{"error":"Not logged in"}')).toBe(false);
    expect(kioskAccepted(200, '<html>Login</html>')).toBe(false);
    expect(kioskAccepted(200, '"ok"')).toBe(false);
  });

  it('reads a long success reply in full', () => {
    expect(kioskAccepted(200, JSON.stringify({ error: null, result: { note: 'x'.repeat(800) } }))).toBe(true);
  });

  it('rejects other "already" failures, such as a used token or an HTML page', () => {
    expect(kioskAccepted(200, '{"error":"Token already used"}')).toBe(false);
    expect(kioskAccepted(200, '<html>Already a member? Log in</html>')).toBe(false);
  });
});
