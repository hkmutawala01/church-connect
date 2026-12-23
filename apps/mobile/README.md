# Church Connect — Member App (Android & iOS)

Native member application for the Church Connect platform, built with
React Native + Expo (100% open-source toolchain) and Expo Router.

Members sign in, select their church (the platform is multi-church: one app,
many congregations), and get their church's announcements, events, sermons,
Bible reading plans, giving with receipts, prayer requests and notifications —
with tenant branding applied inside the app.

## Screens

Welcome · Login · Registration · Church selection · Home · Bible (reading
plans + progress) · Give (funds, mobile money, history + receipts) · Events ·
Sermons + player · My community (groups & ministries) · Prayer ·
Notifications · Profile · Settings (privacy, data export, account deletion
request, sign out).

## Security model

- Access/refresh tokens are stored in the OS keychain/keystore via
  `expo-secure-store` — never in plain AsyncStorage.
- The access token is sent as a Bearer header; refresh tokens rotate on use.
- Offline cache (SQLite) holds only public content (announcements, events,
  sermon lists). Giving, prayer and personal data are never cached.
- Account deletion is a first-class request workflow (app-store compliance).

## Setup

The mobile app is **intentionally outside the pnpm workspace install graph**
(see root `pnpm-workspace.yaml`) to avoid native-module hoisting issues. It
shares source-level packages (`@church-connect/api-client`) via a `file:`
link, so build the shared packages first:

```bash
# from the repository root
pnpm install
pnpm build            # builds packages/* including api-client dist/

# then, in another terminal, start the platform (API + web)
pnpm db:up && pnpm --filter @church-connect/database migrate && pnpm --filter @church-connect/database seed
pnpm dev:api

# mobile app
cd apps/mobile
pnpm install          # separate lockfile
pnpm start            # Expo dev server (scan the QR code)
```

Point the app at your API by editing `extra.apiBaseUrl` in `app.json`
(defaults to `http://127.0.0.1:4000/v1` for local development; Android
emulators should use `http://10.0.2.2:4000/v1`).

Demo account: `member@hkm.example` / `Demo!1234` (after seeding).

## Building for release

Use the standard open-source toolchain — no proprietary build cloud required:

```bash
pnpm prebuild:android   # generates the android/ project (Gradle)
pnpm prebuild:ios       # generates the ios/ project (Xcode)
```

Then build with Gradle (`cd android && ./gradlew assembleRelease`) or Xcode
on macOS. Assets (`assets/icon.png`, `assets/splash.png`,
`assets/adaptive-icon.png`) are placeholders — replace them with the platform
brand artwork before store submission.

## Roadmap

- Push notifications (device token registration API is ready; Expo push
  service or a self-hosted relay to be wired in the release phase).
- Offline attendance capture for authorized team members.
- Family view and church directory search.
