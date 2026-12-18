# Multi Calculator & Kirana Smart App

[![Expo SDK](https://img.shields.io/badge/Expo-SDK%2058-000020?style=flat-square&logo=expo)](https://expo.dev)
[![React Native](https://img.shields.io/badge/React%20Native-0.88.1-61DAFB?style=flat-square&logo=react)](https://reactnative.dev)
[![React](https://img.shields.io/badge/React-19.3.0-149ECA?style=flat-square&logo=react)](https://react.dev)
[![Platforms](https://img.shields.io/badge/Platforms-Android%20%7C%20iOS%20%7C%20Web-38BDF8?style=flat-square)](https://expo.dev)
[![License: MIT](https://img.shields.io/badge/License-MIT-10B981?style=flat-square)](./LICENSE)

An all-in-one, mobile-first utility, finance, market tracking, and commerce app built with **React Native** and **Expo**. Designed around a dark fintech aesthetic with bilingual (**English & Hindi**) support, combining everyday Kirana/shopping calculators, expense & ledger tracking, Indian market paper trading, and Hindu Panchang tools in a single fast application.

---

## Table of Contents

- [Key Features](#key-features)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [Optional Cloud Sync (Supabase)](#optional-cloud-sync-supabase)
- [Building with EAS](#building-with-eas)
- [License](#license)

---

## Key Features

### Calculators & Converters
- **Kirana / Bhav Calculator (`KiranaCalculator`)**
  - **₹ → Weight**: Compute exact grams for any budget (e.g., ₹10 at ₹60/kg = `166.67g`).
  - **Weight → ₹**: Instant price calculation for any quantity (e.g., `250g` at ₹60/kg = `₹15.00`).
  - **Packet Deal Comparison**: Compare two pack sizes and prices side by side to find percentage savings.
  - **Bill & Cart Estimator**: Save calculated items into a live shopping bill.
- **Standard Calculator (`StandardCalculator`)**: Responsive dark keypad with arithmetic operations, percentages, brackets, sign toggle, and calculation history.
- **Discount & GST Calculator (`DiscountCalculator`)**: MRP discount calculations with savings breakdown and quick GST slabs (`0%`, `5%`, `12%`, `18%`, `28%`).
- **Unit Converter (`UnitConverter`)**: Convert Weight (`kg`, `g`, `mg`, `lb`, `oz`, `quintal`), Length (`km`, `m`, `cm`, `mm`, `ft`, `in`, `yard`), and Volume (`L`, `ml`, `gallon`) with one-tap swap.
- **Loan & EMI Calculator (`EmiCalculator`)**: Monthly EMI, total interest, total payable breakdown, and Principal vs. Interest visual ratio bar.
- **Fixed Deposit Calculator (`FdCalculator`)**: Maturity value and interest projection for FD investments.

### Personal Finance & Bookkeeping
- **Kharcha Tracker (`KharchaTrackerScreen`)**: Daily expense tracking with local persistence, printable/PDF export (`expo-print` & `expo-sharing`), and optional multi-device **Family Sync**.
- **Smart Khata (`SmartKhataScreen`)**: Customer/party digital ledger for credit & debit bookkeeping.

### Markets, Alerts & Panchang
- **Indian Stock Market & Paper Trading (`StockMarketScreen`, `OrderDetailsScreen`)**: Simulated equity/short-selling paper trading, portfolio & holdings modals, technical analysis helpers, pre-market **Morning Brief** with daily reminders, and sound-backed **Price Alerts** (`expo-notifications` & `expo-audio`).
- **Gold Rate (`GoldRateScreen`)**: Quick bullion rate & valuation calculator.
- **Tyohaar & Panchang Calendar (`TyohaarCalendarScreen`)**: Daily tithi, nakshatra, yoga, karana, rashi, and festival calendar powered by `panchang-ts`.
- **Multilingual UI**: Built-in **English / Hindi** translation support across screens (`src/i18n/`).

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Framework** | React Native `0.88.1`, Expo `~58.0.26`, React `19.3.0` |
| **UI & Graphics** | `expo-linear-gradient`, `expo-blur`, `react-native-svg`, `@expo/vector-icons` |
| **Storage & Sync** | `@react-native-async-storage/async-storage`, optional Supabase REST/RLS sync |
| **Device APIs** | `expo-haptics`, `expo-notifications`, `expo-audio`, `expo-print`, `expo-sharing`, `expo-image-picker` |
| **Domain Libraries** | `panchang-ts` (Hindu Panchang engine) |
| **Web Support** | `react-native-web`, `@expo/metro-runtime` |

---

## Project Structure

```text
multi-calc-app/
├── App.js                      # Root application shell, navigation state & providers
├── app.json                    # Expo configuration, plugins, icons & Android package settings
├── eas.json                    # EAS Build profiles (development, preview, production)
├── supabase/
│   └── schema.sql              # Database schema & Row Level Security policies for Family Sync
└── src/
    ├── components/             # Reusable modals, cards, charts, drawers & themed headers
    ├── context/                # Auth, Drawer, Language (en/hi), and PriceAlert contexts
    ├── data/                   # Static market datasets (Indian stocks)
    ├── hooks/                  # Date and live Panchang hooks
    ├── i18n/                   # Per-screen English/Hindi dictionaries
    ├── lib/                    # API clients, paper trading, alerts & Kharcha sync storage
    ├── screens/                # Feature screens (Kirana, Calculators, Kharcha, Stocks, Tyohaar)
    ├── theme/                  # Dark OLED color palette & touch hit-slop constants
    └── utils/                  # Panchang helpers, formatting, and web print templates
```

---

## Getting Started

### Prerequisites
- **Node.js** `v18+` (LTS recommended)
- **npm** (bundled with Node.js)
- **Expo Go** on Android/iOS (for quick device testing) or an Android/iOS emulator

### Installation

```bash
git clone https://github.com/ankursrv/multi-calculator-app.git
cd multi-calculator-app
npm install
```

### Development Commands

| Command | Description |
| :--- | :--- |
| `npm start` | Start the Expo Metro bundler (`npx expo start`) |
| `npm run android` | Launch directly on Android device/emulator |
| `npm run ios` | Launch directly on iOS simulator (macOS) |
| `npm run web` | Start the web app (`http://localhost:8081`) |
| `npm run lint` | Run Expo ESLint checks (`npx expo lint`) |

---

## Optional Cloud Sync (Supabase)

**Family Sync** in Kharcha Tracker is disabled by default so the app works 100% offline out of the box. To enable multi-device cloud sync locally:

1. Apply [supabase/schema.sql](./supabase/schema.sql) to your Supabase project.
2. Copy `.env.example` to `.env.local`:
   ```bash
   cp .env.example .env.local
   ```
3. Set your public Supabase project credentials in `.env.local`:
   ```env
   EXPO_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co
   EXPO_PUBLIC_SUPABASE_ANON_KEY=your-anon-public-key
   ```
4. Restart Metro with cache cleared:
   ```bash
   npx expo start -c
   ```

> **Note:** Both `EXPO_PUBLIC_*` variables are pre-configured in [eas.json](./eas.json) for EAS cloud builds. Family data remains isolated through Supabase Row Level Security policies and the user's 8-character family sync code.

---

## Building with EAS

Build an installable Android APK in the cloud using **Expo Application Services (EAS)** without requiring local Android Studio setup:

```bash
# Trigger preview APK build and wait for completion
npx eas-cli build -p android --profile preview

# Trigger preview APK build in the background (non-blocking)
npx eas-cli build -p android --profile preview --no-wait

# Trigger development client or production builds
npx eas-cli build -p android --profile development
npx eas-cli build -p android --profile production
```

---

## PC Cloud Backup (Desktop Companion — `pc-claude-storage`)

The desktop app runs a local HTTP server (`port 47800`) and saves phone files per device into `Documents/PC Cloud Backup` on Windows. Phone and PC connect over the same Wi-Fi (via QR code scan or LAN IP + 6-digit pair code).

### Run locally (development)
```bash
cd desktop
npm install
npm start
```

- **Phone ↔ PC Sync**: Open **PC Cloud Storage** → **Connect**, scan the QR code (or enter the address & 6-digit code), then tap **Backup**.
- **Strict Deduplication**: Identical file bytes (`sha256`) per device are automatically skipped across folders and re-picks so duplicate copies are never saved.
- **Tray Background Service**: Closing the desktop window minimizes to the Windows system tray while the backup server stays active. Use **Quit CloudVault PC** in the tray menu to stop the server.
- **Auto-Updates**: Packaged installer builds check for new GitHub Releases automatically via `electron-updater`.

### AI backup summary (optional, RouterPlus)
The desktop server can summarize the backup library with one AI call to RouterPlus (`https://api.routerplus.com/v1`) when `ROUTERPLUS_API_KEY` is set in the desktop app environment (see `.env.example` — keep the key on the PC only, never with `EXPO_PUBLIC_`). Before the first call, add at least $25 of credit at https://app.routerplus.com/console/billing , then call `POST /api/ai/summary` with a paired device token or pair code.

### Test & release desktop app
```bash
npm --prefix desktop test

# Publish Windows installer via GitHub Actions
git tag desktop-v0.1.6
git push origin desktop-v0.1.6
```

---

## License

This project is licensed under the **MIT License** — see [LICENSE](./LICENSE) for details.
