This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md

## Standing quality bar (user directive — always follow)

- The app must show **no wrong and no missing information of any kind**. Verify every fact from a real source before stating it or writing it into code; never guess, estimate, or fabricate values (times, platforms, delays, stations, speeds, coach positions).
- **Never present simulated/fallback/demo data as live.** Any offline/simulated state must be clearly labelled in the UI.
- **Do not add hardcoded/static station tables, timetables, or data patches** to fill gaps in a live feed. Prefer real dynamic sources and cross-checks; if a source is unavailable, say so honestly rather than inventing data.
- Use the latest stable, compatible technology available, but correctness beats cleverness. Before declaring work done: verify with real data/tests where possible, run `npx expo lint`, `npx expo-doctor`, and `npx tsc --noEmit` when a tsconfig exists.
- When the user asks for a factual answer (train routes, counts, timings), double-check with an independent source and state clearly which source was used and what is uncertain. Admit and correct mistakes immediately instead of doubling down.
- All iconography must match the domain: use **train/rail-related icons only** for a train app (never generic car icons such as `train-car`). Keep each category's icon visually distinct from the others, and verify the icon name exists in the installed icon font before using it.
