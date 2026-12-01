# Titan

A gym app for iOS and Android, built with Expo. It shows today's session from a training block, logs sets, tracks a weekly run target and works out whether each day counts as trained from Garmin, Strava and gym check-ins.

It is built for one person: there are no accounts and no server. Data lives in SQLite on the phone.

<p>
  <img src="docs/images/today-light.jpg" width="200" alt="Today screen in light mode: week strip and today's Chest + Triceps session">
  <img src="docs/images/plan-light.jpg" width="200" alt="Plan screen in light mode: an 8-week block calendar with the deload week hatched">
  <img src="docs/images/session-dark.jpg" width="200" alt="Active session in dark mode: weight and reps steppers and a Log set button">
  <img src="docs/images/settings-dark.jpg" width="200" alt="Settings in dark mode: Strava, Garmin, GymMaster and OpenAI">
</p>

## Features

- **Today:** the date, block, week and phase, a week strip, today's session and the runs left this week.
- **Plan:** a calendar of the whole block, with deload weeks and away dates. Away days skip their sessions.
- **Session logging:** one exercise at a time, with weight and reps steppers, a rest timer and the screen kept awake. Each exercise suggests a load from last week using double progression.
- **Runs:** a target of runs per week with no fixed days. Runs from Strava or Garmin are classified as long, speed or easy from duration and pace. A "Ran today?" tick covers runs done without a watch.
- **Session summary and year recap:** volume, sets against plan, personal records and estimated one-rep max (Epley). The recap can be shared as an image. Past Garmin strength sessions are imported into it.
- **AI blocks:** describe a block in plain language, then review a preview before it replaces the current plan. With an OpenAI API key, Titan calls the OpenAI Responses API with a JSON schema. Without one, it opens ChatGPT with the prompt and reads back the plan you paste in.

## Attendance

Each day's strength status comes from what was recorded that day:

- **trained:** sets were logged in Titan, or Garmin or Strava recorded a strength session
- **visited:** GymMaster recorded a gym check-in, but nothing was logged ("gym visit, nothing logged")
- **missed:** a planned session day in the past with no proof
- **planned:** a session day that is today or still ahead

Runs are tracked separately: a run from Garmin or Strava, or a "Ran today?" tick, marks the day as ran. Rest and away days have no status unless something was recorded.

## Setup

Requires Node.js, [pnpm](https://pnpm.io) 10 and an [Expo](https://expo.dev) account for builds.

```bash
git clone https://github.com/glamboyosa/titan.git
cd titan
pnpm install
```

Create `.env` in the project root. It is gitignored.

```bash
EXPO_PUBLIC_STRAVA_CLIENT_ID=
EXPO_PUBLIC_STRAVA_CLIENT_SECRET=
EXPO_PUBLIC_GYMMASTER_SUBDOMAIN=
EXPO_PUBLIC_TITAN_SYNC_TOKEN=
```

| Variable | Where it comes from |
| --- | --- |
| `EXPO_PUBLIC_STRAVA_CLIENT_ID`, `EXPO_PUBLIC_STRAVA_CLIENT_SECRET` | A Strava API app at [strava.com/settings/api](https://www.strava.com/settings/api). Set its Authorization Callback Domain to `localhost`. |
| `EXPO_PUBLIC_GYMMASTER_SUBDOMAIN` | Optional. The `<gym>` part of your gym's `<gym>.gymmasteronline.com` portal. If it is empty, Settings asks for it. |
| `EXPO_PUBLIC_TITAN_SYNC_TOKEN` | Optional. The same value as `TITAN_SYNC_TOKEN` on the website. It lets the phones share history through glamboyosa.xyz and publish the homepage summary. If it is empty, Settings → Website asks for it. Anyone with the build can use it to read and overwrite that shared history, so only build it in for your own phones. |

`EXPO_PUBLIC_*` values are compiled into the app bundle, so anyone with the build can read them. Strava has no PKCE flow, so its client secret ships this way. Rotate it in Strava's settings if needed.

For EAS builds, set the same variables as EAS environment variables, with `npx eas-cli@latest env:create` or on the project's Environment variables page on expo.dev.

### Connecting services

Open **Settings** in the app and tap **Connect** for each service. Each one opens the service's own sign-in page:

- **Strava:** Strava's OAuth consent page, in the system browser (in an in-app web view in Expo Go on Android). Titan asks for `activity:read_all`.
- **Garmin:** Garmin's SSO page, in an in-app web view. Titan trades the result for Garmin Connect OAuth tokens.
- **GymMaster:** your gym's member portal, in an in-app web view. Titan keeps the email and password to sign in again when the portal session ends.
- **OpenAI:** paste an API key under the OpenAI section. It is only needed for AI blocks.

Tokens, logins and the OpenAI key are stored in the phone's SecureStore. **Disconnect** and **Remove key** delete them.

## Running

```bash
pnpm start
```

Scan the QR code with Expo Go on iOS or Android. Every native module Titan uses is included in Expo Go.

`pnpm web` runs Expo web, which is used for layout checks only. On web, logins are kept in memory and are lost on reload.

```bash
pnpm lint
pnpm typecheck
pnpm test
```

## Building

Builds run on EAS. There is no local Xcode or Android SDK step; `ios/` and `android/` are generated.

Android APK for sideloading:

```bash
npx eas-cli@latest build -p android --profile preview
```

iOS TestFlight build. This needs an Apple Developer team with access to certificates:

```bash
npx eas-cli@latest build -p ios --profile production --auto-submit
```

Forks need their own EAS project: change `owner`, `extra.eas.projectId` and the bundle identifiers in `app.json`, or run `npx eas-cli@latest init`.

## Data that leaves the phone

Titan has no backend. It sends requests only to the services you connect:

| Service | Requests |
| --- | --- |
| Strava (`www.strava.com`) | OAuth token exchange and refresh; reads your activities |
| Garmin (`sso.garmin.com`, `connectapi.garmin.com`, `diauth.garmin.com`) | Sign-in and token refresh; reads activities and strength sets |
| GymMaster (`<gym>.gymmasteronline.com`) | Portal sign-in; reads visit history |
| OpenAI (`api.openai.com`) | Your block request, when you generate a block with a key |

Nothing is sent until a service is connected in Settings. Without an OpenAI key, **New block** can open ChatGPT (`chatgpt.com`) in the browser with the block request in the link; that only happens when you tap it. Workouts, sets and attendance stay in SQLite on the phone.

<details>
<summary>Project layout</summary>

- `src/app/`: screens (Expo Router)
- `src/components/`: UI primitives and screen sections
- `src/data/`: SQLite schema, the seed block, progression, run classification and volume maths
- `src/integrations/`: Strava, Garmin and GymMaster clients and the attendance sync
- `src/theme/`: colour, type and spacing tokens
- `docs/PRD.md`: the product spec

</details>

## Licence

[MIT](LICENSE)
