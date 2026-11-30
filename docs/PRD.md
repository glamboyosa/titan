# Titan — PRD

A personal training app for one user with an iPhone and an Android phone. It shows today's session from the current block, logs sets and checks attendance against real activity data. Adherence still counts on days without the Garmin.

## Problem

Generic workout apps assume one plan, one device and one data source. Training here has four parts:

- A 4-day lifting split (Titan Build) that changes weekly through double progression.
- Three runs a week from Nike Run Club guided plans, on whatever days fit.
- A Garmin that is not always worn.
- A gym whose check-in system (GymMaster) is the only reliable record of gym visits on days without the watch.

## Goals

1. Open the app and see today's session, this week's runs left and whether today already counts as done.
2. Log weight and reps per set quickly in the gym, one-handed, with a rest timer.
3. Suggest next week's load from last week's numbers.
4. Merge Strava, Garmin, GymMaster and manual ticks into one "trained" status per day.
5. Generate a new block from a plain-language request with OpenAI.
6. Ship to TestFlight (iOS) and as a sideloaded APK (Android).
7. Show a per-session summary and a year-end recap: total volume lifted, best lifts and attendance. Include past Garmin strength sessions.

## Open source

- **Licence:** the repo is public on GitHub under the MIT licence.
- **Secrets:** none are committed.
  - Strava client ID and secret are set as EAS environment variables at build time.
  - The OpenAI key, Garmin token and GymMaster login are entered in Settings on the device.
- **No personal data in the repo:**
  - The gym's portal subdomain is set in Settings, not hardcoded.
  - Seed plans and test fixtures use generic data only.
- **README** (written at ship, issue 12):
  - what Titan is, with screenshots in light and dark
  - why it exists
  - features
  - how attendance is worked out
  - setup: Expo, EAS, Strava app, Garmin token, GymMaster subdomain, OpenAI key
  - how to build for TestFlight and as an APK
  - what data leaves the device
  - the licence

## Non-goals

- Apple Health and Health Connect. There is no Apple Watch, so Health data is incomplete and biased toward days with the Garmin. Skip both.
- Social features, accounts, a backend server or cloud sync. Local notifications cover reminders, so no push backend is needed. Add a small Go backend on Vercel only if a feature needs server-triggered pushes, such as Strava webhooks.
- Spotify. It's out of scope for v1.
- Play Store distribution.
- Nutrition, body-weight tracking or form video.

## Users

One user, who is also the developer. Lagos time zone.

## Seed plan: Titan Build (8 weeks)

| Day | Session |
| --- | --- |
| Mon | Chest + Triceps |
| Tue | Lower + Core |
| Wed | Recovery, walking |
| Thu | Back + Biceps |
| Fri | Chest + Arms + Delts |
| Sat, Sun | Recovery, walking |

- **Progression:** double progression. When every working set hits the top of the rep range with good form at 1–3 reps in reserve (RIR), add the smallest weight increment. Otherwise add reps.
- **Rest:** 90–120 s for compound lifts and 60–90 s for isolation lifts.
- **Week phases:** weeks 1–2 at 2–3 RIR, weeks 3–6 at 1–3 RIR, week 7 at 1–2 RIR, and week 8 as a deload: cut a third to half of the sets and train at 3–4 RIR.
- **Steps:** a daily target of 10,000 steps, shown but not tracked.

The week 3 email lists the exercises. They become the seed data, transcribed in issue 3.

## Running: fluid weekly target

The weekly target is 3 runs, with no fixed days.

| Type | Duration |
| --- | --- |
| Long | 35–45 min |
| Speed | 15–25 min |
| Easy / recovery | 15–25 min |

- Today shows how many runs are left this week, for example "2 runs left: Long, Easy".
- A run counts when Strava or Garmin reports a run that day. The app guesses its type from duration and pace, and the user can change it.
- Runs are done in Nike Run Club. NRC doesn't sync to Strava or Garmin, so a run done without the watch needs a manual tick: one tap ("Ran today?") plus a type.
- Unused run slots don't carry over or show as failures. The week just ends.

### Guided run cards

Each run slot can hold a saved NRC guided run, for example a 30-minute run with a named coach. The card shows:
- title, coach, duration or distance, and run type
- a cover image
- an "Open in NRC" button that launches that run in the Nike Run Club app

How it works:
- **Saving a run:** share a guided run from NRC into Titan, or paste its share link. Titan stores the link and the details. The details come from the share-link page if it exposes them, otherwise you type them in.
- **Opening a run:** Titan opens the stored link. If it's a universal link (iOS) or app link (Android), the phone hands it to NRC.
- **Cover image:**
  - Nike's artwork is never committed to the public repo.
  - The image comes from the share link's preview image at runtime, or from a photo you pick, kept only on the device.
  - Without either, the card falls back to Titan's own type-only style.
- **Unconfirmed:** whether NRC share links open the exact run in the app. There's no public documentation of NRC's URL scheme. Issue 6 starts with a short spike: share two guided runs from NRC, then test the links on both phones.

## Attendance: sources of truth

Each day gets a status: **trained**, **partial**, **missed**, **rest** or **away**. Evidence comes in priority order:

1. **Logged sets in Titan:** strongest evidence for lifting.
2. **Garmin:** activities from the personal API token, covering strength and runs.
3. **Strava:** activities through OAuth, mainly runs (Garmin auto-uploads).
4. **GymMaster visits:** proof of a gym visit when nothing else exists. A visit with no logged sets shows as "went to gym, no log".
5. **Manual tick:** last resort.

Each day stores its evidence with its source, so the calendar can show why a day counts.

## Volume and recap

### Logging rule

- Always log the load in one hand (or one implement) and the reps for one side.
- Each exercise records how it is loaded, so the app does the doubling and the user never has to decide:

| Loading | Example | Volume per set |
| --- | --- | --- |
| `single` | Barbell, machine, cable with a bar | weight × reps |
| `pair` | Two dumbbells at the same time | weight × reps × 2 |
| `unilateral` | Single-arm pushdown, one side at a time | weight × reps × 2 (both sides) |

- For example, a single-arm pushdown at 10 kg × 12 is logged as "10 kg × 12" and counts 240 kg.
- A side done for fewer reps can be logged separately. The default is one entry that covers both sides.

### Session summary

Shown after each session:
- duration
- total volume
- sets completed against the plan
- personal records (PRs): heaviest weight and best estimated one-rep max (e1RM, Epley) per exercise
- the change from last week

### Year-end recap

Shown from December onward. Rendered as one scrollable screen that can be shared as an image:
- total volume and sessions, gym visits and runs
- best lifts by e1RM
- the most-trained muscle group
- longest streak of weeks hitting plan
- run minutes by type
- the month with the most volume

### History import

- **Garmin:** strength activities include exercise sets (weight and reps) in their FIT files. They are imported as past `SetLog`s marked `source: garmin`, and Garmin's exercise names are mapped to Titan names.
- **Strava:** strength activities have only duration and heart rate, with no sets. They count toward sessions and time, not volume.
- **Unilateral sets from Garmin:** Garmin can't tell which arm. They are imported as recorded and shown with an "imported" tag. Garmin sets count toward the recap but are never used for progression suggestions.

## Screens

- **Today:** date, block, week N of M and phase. Shows the week strip, away banner, today's session card, runs left, evidence chips (Garmin, Strava, Gym) and a start button.
- **Session sheet:** lists exercises with warm-ups. Each working set shows its rep target and RIR, last week's numbers, and the suggested load.
- **Active session:** focuses one exercise at a time. Weight and reps use steppers (big tap targets, no keyboard by default). Checking a set off starts the rest timer. The screen stays awake.
- **Plan:** a block calendar grid with legends for strength, run, deload, away and skipped. Includes an away-dates list and add form, plus a "New block" button.
- **New block:** a prompt field, start date and week count. Generates with OpenAI and shows a preview to accept or regenerate.
- **Add session:** extra strength or cardio from a template list.
- **Settings:** connections (Strava, Garmin, GymMaster, OpenAI key), units (kg), theme (system, light or dark), and data export as JSON.

## Design

The look is brutalist and editorial: heavy condensed display type, monospace caps for labels, hairline rules and hard 1–2 px borders. There are no shadows, gradients or rounded cards. It takes inspiration from the reference screenshots but has its own identity:

- **Type:** pick a different display face and accent color from the reference, and settle them in a prototype pass (issue 2).
- **Color:** OKLCH tokens covering ink, paper, rule, accent, run and muted. Light and dark themes follow the system setting, with a manual override.
- **Numbers:** tabular figures everywhere numbers change (weights, reps, timer).
- **Motion:** only where it helps.
  - Sheets spring in and can be dismissed by dragging.
  - Set checkboxes give press feedback.
  - The rest timer has a progress bar.
  - Week-strip selection animates.
  - Reduced-motion settings are respected.
- **Touch:** tap targets of at least 44 pt. Weight and reps controls sit within reach of the thumb.

Apply the emil design skills during the build. Finish with an emil-ui-polish pass.

## Technical approach

- **Expo:** the latest SDK, TypeScript, Expo Router and a dev client build.
- **State and storage:** `expo-sqlite` holds blocks, sessions, set logs, runs, evidence and away dates. `expo-secure-store` holds tokens, the OpenAI key and the GymMaster credentials.
- **Motion:** `react-native-reanimated` and `react-native-gesture-handler`.
- **Builds:**
  - EAS cloud builds. There is no local Xcode and no Android SDK.
  - iOS goes to TestFlight through EAS Submit.
  - Android ships as an APK through EAS internal distribution.
- **Verification:**
  - Unit tests (Jest) cover progression, run classification and attendance merging.
  - UI checks run on Expo web through browser-review and katalepsis, then on real devices.
- **Strava:** port the gbs OAuth flow (`src/server/strava.ts`, `src/pages/strava/callback.ts`) to `expo-auth-session` with an app redirect scheme. Strava has no PKCE, so the client secret ships in the build. That's acceptable for a single-user TestFlight app. The app refreshes the token before expiry and stores it in SecureStore.
- **Garmin:** the Garmin Connect personal API token (self-serve, read-only, pulls activities). The user pastes it in Settings.
- **GymMaster** (see `docs/spikes/gymmaster.md`):
  - The member's email and password stay in SecureStore.
  - The app logs in to the portal when it opens and on refresh. If a request comes back as the login page, it logs in again.
  - Visits are pulled from the JSON visit-history endpoint.
  - Showing the QR check-in may require an always-on session. That's decided in issue 11.
- **OpenAI:**
  - The key is pasted in Settings and never put in the bundle.
  - Uses structured output with a JSON schema that matches the block model, validated once at the boundary.
  - The model is the latest available when issue 8 is built.

## Data model (sketch)

- `Block`: id, name, startDate, weeks, phases[] (week range, RIR target, deload flag), active.
- `SessionTemplate`: blockId, weekday, title, kind (strength), exercises[].
- `ExerciseTemplate`: name, muscleGroup, loading (single, pair or unilateral), sets, repMin, repMax, restSec, warmups[].
- `SetLog`: date, exercise, setIndex, weightKg, reps, rir?, completedAt, source (titan or garmin).
- `RunTarget`: blockId, type (long, speed, easy), minMin, maxMin.
- `Evidence`: date, source (log, garmin, strava, gymmaster, manual), kind (strength, run, visit), externalId, durationMin?, raw.
- `Away`: start, end, note.

## Milestones and issues

Each issue is a branch in a worktree, with the user as human-in-the-loop for review, and aims for about 200 changed lines.

1. **Spike: GymMaster access.**
   - The gym's member web portal is at `<gym>.gymmasteronline.com/portal/login`. The subdomain is set in Settings and never committed.
   - The user logs in, either in the built-in browser or by mirroring the iPhone, while the agent watches the network calls.
   - Record:
     - the login request and token shape
     - token lifetime
     - the visit history endpoint, if any
     - the check-in QR payload and whether it rotates
   - Output: a findings note and a go/no-go for issues 7 and 11. Timebox: one session.
2. **Scaffold and design system.**
   - Expo app, router, theme tokens (light and dark), fonts and base primitives (Text, Rule, Button, Sheet, Stepper).
   - Prototype two or three type and accent directions, then pick one.
   - Expo web runs for browser checks.
3. **Data layer and seed.**
   - SQLite schema and migrations.
   - Seed Titan Build: weeks 1–8, sessions, run targets and phases.
   - Unit tests for date-to-week and phase resolution.
4. **Today and Plan screens.**
   - Week strip, session card, runs-left card, block calendar grid, away dates.
5. **Session logging.**
   - Session sheet, active session, steppers, rest timer and keep-awake.
   - Progression suggestion from last week (unit tested).
6. **Fluid runs and manual ticks.**
   - Runs-left logic, the "Ran today?" quick tick, and run-type classification (unit tested).
   - Spike first: test whether NRC share links open the run in NRC on both phones.
   - Guided run cards: save a run from a share link, show the card, and open it in NRC.
7. **Integrations.**
   - Strava OAuth and activity pull, the Garmin personal token pull, and GymMaster visits (per issue 1).
   - Pull when the app opens and on pull-to-refresh.
   - Attendance merge, unit tested.
8. **AI block generation.**
   - New block sheet, OpenAI structured output, preview, then accept and activate.
9. **Ship.**
   - EAS project, bundle IDs and icons (done).
   - **Android:** a sideloaded APK on the Android phone (`eas build -p android --profile preview`).
   - **iOS testing:** use Expo Go on the iPhone (`pnpm exec expo start`, then scan the QR code). Every module Titan uses ships in Expo Go, so nothing blocks testing on iOS.
     - One exception: OAuth redirects use the `exp://` scheme inside Expo Go, so Strava login is checked there separately.
   - **iOS distribution is the last step:** TestFlight needs an Apple team whose developer portal can create certificates. Decide at the end:
     - either pay for the user's own Individual Apple Developer Program enrollment
     - or wait for the shared team to grant "Access to Certificates, Identifiers & Profiles"
     - then run `eas build -p ios --profile production --auto-submit`
10. **Summary, recap and history import.**
    - Volume math, PRs and e1RM (unit tested).
    - Session summary screen and year-end recap screen, shareable as an image.
    - Garmin FIT strength import with exercise-name mapping.
11. **QR check-in on both phones (aside).** If issue 1 shows the QR payload can be generated from the member token, show it in the app on both phones.
12. **Open source and portfolio.**
    - MIT licence, README and a secrets audit before the repo goes public.
    - Add Titan to the gbs home page as project 07 in the "MAKING" list (`src/pages/index.astro`), with a matching count bump.
    - Optionally add a notes page in the style of `katalepsis.astro`.
    - Launch posts, all drafted for the user to approve and send themselves:
      - a message to a friend about what was built
      - a scheduled LinkedIn post with screenshots
      - an X post quoting the post that inspired Titan
13. **Local notifications.** Scheduled on the device with `expo-notifications`; no backend.
    - a morning reminder naming today's session
    - a nudge when a planned run slot is still open late in the week
    - an alert when the rest timer ends while the app is in the background
14. **Logo and sprite animation.**
    - An animated Titan mark for the splash and the empty states.
    - Small sprite animations for moments worth celebrating: a PR, a full week on plan, the year-end recap.
    - Takes its direction from the user's other projects: pulse, katalepsis, conclave and glamboyosa.xyz/wishlist.
    - Respects reduced motion.
15. **Day, week and month recaps.** History is the point of tracking, so the recap goes beyond the year view.
    - A Recap screen with Day, Week, Month and Year tabs. Each shows:
      - sessions against plan
      - volume, and the change from the previous period
      - new PRs
      - gym visits
      - runs, with minutes by type
      - the top exercises
    - Tapping a past day on Today or Plan opens that day's recap: what was logged or synced and where it came from.
    - It reuses issue 10's volume and PR maths, plus the attendance rules: trained, gym with no log, missed.
    - Empty periods still look designed.

## Risks

| Risk | Mitigation |
| --- | --- |
| GymMaster has no member visit endpoint, or it limits sessions per device | The spike decides early. Fall back to manual "went to gym" ticks. |
| The Strava client secret ships in the app | A single-user TestFlight app is acceptable. The secret can be rotated in the Strava settings. |
| The Garmin personal API limits rate or scope | Pull only on app open, and cache activities in SQLite. |
| The EAS free tier has a build queue | Build sparingly. Use Expo web and the dev client for iteration. |

## Open questions

- When Titan Build ends, does the next block come from the AI generator, or should the app repeat Titan with new loads?
