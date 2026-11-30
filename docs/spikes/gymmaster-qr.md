# Spike: GymMaster door check-in

## Start here

This is a hand-off for a coding agent picking up the door check-in.

- **Repo:** the Titan checkout, on GitHub at `glamboyosa/titan`. It's public, so never commit the gym's subdomain, API keys, tokens or personal data.
- **Read first:**
  - `AGENTS.md`: the stack (Expo SDK 58, Expo Router, pnpm) and the rule to check Expo's versioned docs before touching an Expo API
  - `README.md`: setup, including `.env`
  - this file
- **Setup:**
  - Run `pnpm install`. Use pnpm, not npm or Yarn.
  - Copy `.env` from the owner. It holds `EXPO_PUBLIC_GYMMASTER_SUBDOMAIN` and the Strava keys; see the README's table.
- **Run it on a phone:**

  ```bash
  pnpm exec expo start --go --tunnel
  ```

  Open the QR it prints in Expo Go. The camera, SecureStore and the GymMaster app hand-off only work on a real phone, not in Expo web. The server writes to `~/.expo`, so run it where it can.
- **Logs:** GymMaster replies show up in that terminal as `[sync gymmaster] …` lines. They only appear in dev builds.
- **Check your work:** run `pnpm lint`, `pnpm typecheck` and `pnpm test`. The kiosk tests are in `src/integrations/gymmaster/kiosk.test.ts`.
- **Builds:** EAS builds the Android APK (`npx eas-cli@latest build --platform android --profile preview`). The phone's dev server is all you need while working on this.

**Result:** partly solved. The gym uses GymMaster's documented kiosk flow: a screen at the door shows a QR, and the member's phone scans it. Titan scans that code itself. It first tries to check in with the member's saved GymMaster login. If GymMaster doesn't accept that, Titan hands the code to the official GymMaster app, which checks the member in. A gym test confirmed the hand-off. GymMaster turned down Titan's own call because it had no API key (see below).

## How the door works

- The screen at the door shows a QR that changes about every 60 seconds.
- There is no scanner at the door. A phone showing a QR can't get in, so Titan's older "re-render a saved code" page (`src/app/check-in.tsx`, `src/integrations/gymmaster/check-in.ts`) can't open this door.
- The QR's text is a deep link into the official app:

  ```text
  gymmaster://checkin/<base64>
  ```

- The base64 part decodes to a door id and a short token:

  ```text
  door/1/token/123456
  ```

  These values are made up. Real ones expire within a minute, but keep them out of the repo anyway.
- GymMaster's manual says the official app also checks the phone's location before it unlocks the door. Sources:
  - [QR Code Access – Member Check-In](https://www.gymmaster.com/help/help_qrcode_access_member_check_in)
  - [Dynamic QR Code](https://www.gymmaster.com/user-manual/manual_access_manage_door_qr_enable_dynamic/)

## What Titan does

Code: `src/components/check-in/door-scanner.tsx` and `src/integrations/gymmaster/index.ts`.

1. Today → Check in → "Scan the door screen" opens the camera (`expo-camera`'s `CameraView`, QR only).
2. `parseKioskCode` reads the scanned text. Anything that isn't a `gymmaster://checkin/` link is ignored, and the camera keeps scanning.
3. `tryKioskCheckIn` signs in to the member portal with the email and password saved in SecureStore (the same login the visit sync uses). Then it posts the door and token:

   ```text
   POST https://<subdomain>.gymmasteronline.com/portal/api/v2/member/kiosk/checkin
   Content-Type: application/x-www-form-urlencoded

   doorid=<door>&door=<door>&token=<token>
   ```

   In dev builds, the reply's status and first 600 characters are logged to the Metro console as `[sync gymmaster] kiosk check-in …`.
4. `kioskAccepted` decides the outcome:
   - A JSON error saying the member is "already checked in" (or logged or signed in) counts. This covers a member who already checked in at reception or with the official app.
   - Otherwise it needs a 2xx status and JSON with no `error`.
5. If the reply is accepted, Titan shows "You're in". It records a GymMaster visit for today and syncs, so the day counts at once.
6. Otherwise Titan opens the scanned link with `Linking.openURL`. The official app opens and checks the member in. Titan shows "Opened the gym app" with GymMaster's reply underneath. The same hand-off happens when Titan's own try fails before GymMaster answers, for example a refused saved login or no signal.

The saved login never signs itself out. A refused sign-in fails that sync only, and the next sync tries again (`gymMasterStatus` in `src/integrations/gymmaster/index.ts`).

## What the gym test showed

On the first scan at the door, GymMaster replied:

```text
200 {"error":"No API Key","result":null}
```

- The endpoint exists and accepts the request's shape far enough to check for a key.
- The portal session cookie isn't enough. The member API wants an `api_key`, which the official app ships with. Titan doesn't have one.
- The hand-off to the official app then checked the member in.

## What's still unknown

- **How to get an API key.** Not checked yet: GymMaster's API docs appear to issue keys to the gym, not to members. Options:
  - ask the gym for a member API key for personal use
  - keep handing off to the official app, which works today

  Don't pull a key out of the official app: that's the vendor's credential, not the member's.
- **Whether the field names are right.** `doorid`, `door` and `token` are a guess. GymMaster checked the key before the fields, so they're untested.
- **The reply format.** We haven't seen a success or "already checked in" reply yet. If "already" is worded differently, update `kioskAccepted` and its tests in `src/integrations/gymmaster/kiosk.test.ts`.
- **Does "already checked in" open the door?** Titan counts that reply and doesn't hand off. If the door stays shut, the member taps the door screen's code again with the official app.
- **Duplicate check-ins on the day.** The scan's visit row (`door-<date>`) and the sync's row (keyed by GymMaster's timestamp) both stay, so day detail can list two check-ins. Attendance counts days, so totals are right.
- **Location.** The official app checks the phone's location. If the API wants coordinates, Titan would need `expo-location` and would send them with the request.

## Next steps for whoever picks this up

1. If the gym provides an API key: have the member enter it in Settings and keep it in SecureStore, like the GymMaster login. Not an `EXPO_PUBLIC_` variable: those are bundled into the app, where anyone with the build can read them. Read GymMaster's member API docs for the member login call that returns a token, and send `api_key` plus that token with the kiosk check-in.
2. Scan the door with Titan and read the `kiosk check-in` line in the Metro console. If the error names a missing field, rename the form fields to match.
3. Once a direct check-in works, consider removing the re-render page and its saved-code storage, since this gym's door can't use it.
4. Until then, the hand-off is the working path. Nothing needs to change for it.
