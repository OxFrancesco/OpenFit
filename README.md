# OpenFit

[![Download for Android](https://img.shields.io/badge/Download_for_Android-OpenFit.apk-2e7d32?style=for-the-badge&logo=android&logoColor=white)](https://github.com/OxFrancesco/OpenFit/releases/latest/download/OpenFit.apk)

Android 8 or newer, ARM64 devices. Download the APK on your phone, open it, and allow installation from your browser when Android asks. Install future versions over the existing app to keep your data. See [release notes](https://github.com/OxFrancesco/OpenFit/releases/latest).

OpenFit is a gym log that also shows what your watch, ring or strap recorded. Workouts, plans and history work offline and without an account. The dashboard has configurable activity rings, metric cards and home-screen widgets, and combines every source without counting anything twice.

Health data stays on your device. The server holds only encrypted access to the accounts you connect and passes their data through when you ask for it.

## Wearables

The quickest route for most devices is **Health Connect** on Android or **Apple Health** on iPhone: turn on sync in the brand's own app, then allow OpenFit to read it. Open **Settings → Wearables and apps** for everything else.

### What works and how it was checked

Nothing here has been tested with a physical wearable or a live provider account yet. The last column says exactly what was checked.

| Route | Status | What it imports | How it was verified |
| --- | --- | --- | --- |
| Health Connect (Android) | Working in earlier releases; new data types added | Steps, distance, floors, energy, heart rate, resting heart rate, HRV, SpO₂, breathing rate, VO₂ max, sleep with stages, weight, body fat, lean mass, blood pressure, skin temperature change, blood glucose, nutrition, water and workouts with calories, distance, heart rate and climb | Automated tests with a simulated Health Connect library, and a generated Android manifest. New types not tested on a phone |
| Apple Health (iPhone) | Working in earlier code; new data types added | As above, without climb totals and skin temperature change | Type checks and shared logic tests only. **The changed Swift code has not been compiled**: this needs a Mac |
| FIT, TCX, GPX files (also `.gz` and `.zip`) | Working | One workout per session: sport, time, distance, calories, heart rate, climb | Real FIT and GPX sample files from several device brands, plus an import in a browser. TCX only with a hand-written sample |
| Bluetooth heart rate | Built, needs a sensor test | Live heart rate; saves average and maximum | Packet decoding tested against the Bluetooth specification. Connecting to a real sensor not tested |
| Oura | Needs credentials | Sleep, readiness, HRV, resting heart rate, activity, workouts | Tests with sample answers written from Oura's published API. No live account |
| WHOOP | Needs credentials | Recovery, sleep, HRV, resting heart rate, energy, workouts | As Oura |
| Withings | Needs credentials | Weight, body fat, blood pressure, sleep, steps, workouts | As Oura |
| Polar | Needs credentials | Workouts from the day of connecting, sleep, HRV, steps, calories | As Oura |
| Wahoo | Needs credentials | Workouts | As Oura |
| Garmin, own key | Off by default | Workouts, sleep, HRV, resting heart rate, steps, calories, weight | As Oura. Garmin allows personal, non-commercial use only |
| Garmin Connect | Needs partner approval | Nothing yet; connection only | Connection flow tested with simulated answers |
| Strava | Needs written approval | Nothing. Strava's API terms rule out a combined log | Connection flow tested with simulated answers |

The connect, refresh, sync, disconnect and account-deletion flows also run against the real Cloudflare runtime locally, with simulated providers (`bun run --cwd workers/health-agent test:agent`).

### By brand

What each brand shares with the phone comes from the brand's help pages (December 2026), not from our own tests. "Not confirmed" means we found no clear official statement.

| Brand | Android, Health Connect | iPhone, Apple Health | Direct |
| --- | --- | --- | --- |
| Apple Watch | – | Yes | – |
| Samsung Galaxy Watch and Ring | [Yes](https://developer.samsung.com/health/blog/en/accessing-samsung-health-data-through-health-connect), without HRV, resting heart rate and active calories | No | – |
| Fitbit, Pixel Watch | [Yes](https://support.google.com/googlehealth/answer/14506680), without SpO₂ and active calories | [Yes](https://support.google.com/googlehealth/answer/17037331), without HRV | – |
| Garmin | Yes: workouts, steps, heart rate, sleep, weight | Yes | Own key, or FIT files |
| Oura | [Yes](https://support.ouraring.com/hc/en-us/articles/10786105824531) | [Yes](https://support.ouraring.com/hc/en-us/articles/360025438734), without HRV | API |
| WHOOP | [Yes](https://support.whoop.com/s/article/Google-Health-Integration-For-Android), without heart rate and HRV | [Yes](https://support.whoop.com/s/article/Apple-Health-Integration) | API |
| Polar | [Yes](https://support.polar.com/ae-en/flow-app-health-connect) | Yes | API, Bluetooth, files |
| Withings | Not confirmed which data | Not confirmed which data | API |
| RingConn | [Yes](https://ringconn.com/blogs/guides/wearable-data-sync), without HRV | Not confirmed | – |
| COROS | Not confirmed | Yes | FIT files |
| Wahoo | Not confirmed which data | Not confirmed which data | API, Bluetooth, FIT files |
| Amazfit (Zepp), Nothing, CMF | Probably; not confirmed which data | Probably; not confirmed which data | Files, if the app exports them |
| Xiaomi, OnePlus, OPPO, Ultrahuman, Peloton | Not confirmed which data | Not confirmed which data | – |
| Suunto, Huawei | No confirmed support | Not confirmed | FIT files (Suunto) |
| Strava | [Yes](https://support.strava.com/en-us/articles/15401554-health-connect-and-strava): time, distance, calories | Yes | Files |

Not built: the Google Health cloud API (needs a yearly paid security assessment and was retired on purpose), the Fitbit Web API (shut down in November 2026), and the Suunto and COROS APIs (companies or partners only).

### How sources are combined

- Totals such as steps take the best single source for each day. They are never added together.
- Averages such as HRV use one source for the whole period, because brands measure them differently.
- The same workout from several apps appears once, with every source named.
- Data read directly from Oura, WHOOP, Withings and Wahoo is left out of the AI export, because their terms do not clearly allow that use. WHOOP data more than a day old is deleted the next time OpenFit opens, then read again.
- Disconnecting a provider ends its access and deletes its data from the device.

## Run locally

Use Bun and the [Expo SDK 56 documentation](https://docs.expo.dev/versions/v56.0.0/).

```sh
bun install
bun run start
bun run android
bun run ios
```

Health Connect, Apple Health and Bluetooth need a development or release build. They do not work in Expo Go, and an over-the-air update cannot add them.

Create `.env.local`:

| Variable | Needed for |
| --- | --- |
| `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` | Starting the app |
| `EXPO_PUBLIC_API_BASE_URL` | Phone apps, to reach the server routes |
| `CLERK_SECRET_KEY` | Server: checking sign-in |
| `HEALTH_AGENT_URL`, `HEALTH_AGENT_CLERK_API_TOKEN` | Server: reaching the [worker](workers/health-agent/README.md) |
| `OPENROUTER_API_KEY` | Server: reading a schedule from a photo, PDF or text |
| `FITNESS_OAUTH_STATE_KEY` | Server: connecting wearables. Random, at least 32 characters |
| `FITNESS_PUBLIC_ORIGIN` | Server: connecting wearables. The public address, such as `https://avg-francesco-fitty.expo.app` |

Never put a secret in a variable that starts with `EXPO_PUBLIC_`: those are built into the app.

## Turn on a wearable account

1. Register OpenFit with the provider and enter its redirect address exactly.
2. Put the client id in `vars` in `workers/health-agent/wrangler.jsonc`. Values set only in the Cloudflare dashboard are overwritten on deploy.
3. Store the secret: `cd workers/health-agent && bunx wrangler secret put OURA_CLIENT_SECRET`.
4. Set `FITNESS_OAUTH_STATE_KEY` and `FITNESS_PUBLIC_ORIGIN` on the app server.
5. Deploy the worker first, then the app server.

| Provider | Register | Redirect address | Worker variable and secret |
| --- | --- | --- | --- |
| Oura | [cloud.ouraring.com](https://cloud.ouraring.com/oauth/applications) | `https://avg-francesco-fitty.expo.app/api/fitness/oura/callback` | `OURA_CLIENT_ID`, `OURA_CLIENT_SECRET` |
| WHOOP | [developer-dashboard.whoop.com](https://developer-dashboard.whoop.com) | `https://avg-francesco-fitty.expo.app/api/fitness/whoop/callback` | `WHOOP_CLIENT_ID`, `WHOOP_CLIENT_SECRET` |
| Withings | [developer.withings.com](https://developer.withings.com/dashboard/) | `https://avg-francesco-fitty.expo.app/api/fitness/withings/callback` | `WITHINGS_CLIENT_ID`, `WITHINGS_CLIENT_SECRET` |
| Polar | [admin.polaraccesslink.com](https://admin.polaraccesslink.com) | `https://avg-francesco-fitty.expo.app/api/fitness/polar/callback` | `POLAR_CLIENT_ID`, `POLAR_CLIENT_SECRET` |
| Wahoo | [developers.wahooligan.com](https://developers.wahooligan.com) | `https://avg-francesco-fitty.expo.app/api/fitness/wahoo/callback` | `WAHOO_CLIENT_ID`, `WAHOO_CLIENT_SECRET` |

Limits before a provider approves the app: Oura 10 users, WHOOP 10 members, Withings 100 users, Wahoo sandbox only. Garmin's own-key route needs no registration: set `GARMIN_PERSONAL_API_ENABLED` to `"true"` in `wrangler.jsonc` after reading [Garmin's terms](https://developer.garmin.com/gc-developer-program/personal/personal-faq/).

### Add a brand

Add an entry to `shared/wearable-providers.ts` and a module in `workers/health-agent/src/providers` that returns the records defined in `shared/wearables.ts`. The routes, connection screen, storage, merging and deletion need no changes. Its redirect override and client-id variables go in `src/lib/fitness-connections-server.ts` and `wrangler.jsonc`.

## Validate

```sh
bun run lint
bunx tsc --noEmit
bun test src
bun run --cwd workers/health-agent check
bun run --cwd workers/health-agent test
bun run --cwd workers/health-agent test:agent
EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY=<your key> bunx expo export --platform web
```

These do not show that a physical phone, watch or provider account works. Test on both platforms before a store release.

## Health behavior

Android shows up to 30 days, iPhone and web up to 90. Widgets refresh while OpenFit is open and, when the user grants background read, about every 30 minutes. Daily totals reset to `--` after midnight until the next read. Missing records stay empty rather than zero. OpenFit never writes to Health Connect or Apple Health.

Connected accounts are read when OpenFit opens, at most once an hour, or with **Update**. The first read covers 30 days.

**Settings → Backup and export** has a backup file for workouts, plans, own exercises and imported files, and a Markdown export for an AI chat of your choice. Both are created on the device.

See [device health migration](docs/device-health-migration.md) for the retired Google integration and release requirements.

## Deploy

The web app uses Expo Hosting. Export first, then deploy to the existing project.

```sh
bunx eas-cli deploy --prod --non-interactive --environment production
```

The [health agent](workers/health-agent/README.md) uses the personal Cloudflare account pinned in its Wrangler config.

## Workout plans

Open **Train → Plans → New plan** and paste a schedule or select a JPEG, PNG, WebP, or PDF up to 8 MB. Choose the output language, then select **Import plan**. Sign-in is required for analysis. Imports save automatically on this device. Each plan has reusable workout days, and **Build manually** lets you create a template without AI. **Edit schedule** changes prescriptions, adds days and exercises, or removes entries. The previous single saved schedule migrates into this library.

**Log** opens immediately for matched strength exercises, prefills fixed sets and reps, and carries the trainer's prescription and rest instructions into notes. Review the actual weight and reps before saving a completed workout. Cardio, mobility, and stretching stay in day order as instructions. Reimport an older plan to apply the improved PDF extraction and matching.

The server uses `OPENROUTER_API_KEY`, `openai/gpt-6-luna` for reading and translation, and `typesafe/jev-1.14` through OpenRouter's Decisions API for catalog matching. The matcher is pinned to a version so the thresholds below keep their meaning; the server logs the model OpenRouter actually served and warns when it differs. Keep the key in `.env.local` and the Expo project's sensitive production environment. Never use an `EXPO_PUBLIC_` key variable. The configured OpenFit key has a $5 total cap.

Extraction keeps original names, translated names, days, muscle columns, prescriptions, and shared rest instructions. Unique catalog names and aliases match locally. JEV handles remaining strength entries with the full exercise catalog and a no-match option, in parallel requests of up to 25 entries. Failed provider calls (500, 502, 503, 529 or network errors) are retried once. Matches below 0.8 choice probability require manual selection, and the top three alternatives become one-tap suggestions. These are conservative starting thresholds, not calibrated accuracy guarantees. Up to 60 entries per plan and 100 saved plans are supported. New native builds are required for `expo-document-picker`.

Run `bun test src/lib/workout-schedule.test.js` for regression checks. `bun scripts/verify-workout-import.js [path-to-png-or-pdf]` makes paid provider calls using a synthetic Italian schedule and expects bench press, lat pulldown, and back squat in that order.
