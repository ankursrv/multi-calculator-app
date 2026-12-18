# Multi Calculator & Kirana Smart App 📱✨

An all-in-one modern, high-performance mobile and web calculator app built with **React Native** and **Expo**. Features a specialized Kirana / Bhav (Price ↔ Weight) calculator alongside everyday mathematical and financial utility tools.

---

## 🌟 Key Features

### 1. 🛍️ Kirana / Bhav Calculator (Price ↔ Weight)
- **₹ ➔ Wazan (Price to Weight)**: Calculate exact grams for any budget (e.g., Sugar @ ₹60/kg, ₹10 budget = **166.67g**).
- **Wazan ➔ ₹ (Weight to Price)**: Get instant pricing for any weight (e.g., 250g @ ₹60/kg = **₹15.00**).
- **Packet Deal Comparison (Sasta Kaun Sa?)**: Compare two packet sizes & prices to see which gives more value and calculate % savings.
- **Shopping Cart / Bill Estimate**: Save items as you calculate to track your total shopping cart bill.

### 2. 🔢 Standard Calculator
- Clean, responsive glassmorphism/dark theme keypad.
- Supports addition, subtraction, multiplication, division, percentage, sign toggle, brackets, and full calculation history.

### 3. 🏷️ Discount & GST Calculator
- Calculate discounted price from MRP with instant savings banner.
- Add or evaluate GST brackets (0%, 5%, 12%, 18%, 28%).
- Quick % chips for fast calculation.

### 4. ⚖️ Unit Converter
- **Weight**: kg, g, mg, lb, oz, quintal.
- **Length**: km, m, cm, mm, ft, in, yard.
- **Volume**: L, ml, gallon.
- Instant 1-tap swap feature.

### 5. 🏦 Loan & EMI Calculator
- Calculate monthly EMI, total interest, and total payable amount.
- Visual breakdown ratio bar of Principal vs Interest.

---

## 🚀 Getting Started

### Prerequisites
- Node.js (v18+)
- npm or yarn

### Installation
```bash
# Clone the repository
git clone https://github.com/ankursrv/multi-calculator-app.git

# Navigate to project folder
cd multi-calculator-app

# Install dependencies
npm install
```

### Running Locally

#### 📱 Mobile (Expo Go)
```bash
npm start
```
Scan the QR code displayed in the terminal with the **Expo Go** app on your Android or iOS device.

#### 🌐 Web Browser
```bash
npm run web
```
Opens the app directly in your browser at `http://localhost:8081`.

---

## 📦 Building Standalone APK (Android)

Using EAS (Expo Application Services) Cloud Build:
```bash
npx eas-cli build -p android --profile preview
```

---

## 🛠️ Built With
- **React Native** & **Expo SDK 58**
- **Expo Vector Icons** (Ionicons, MaterialCommunityIcons)
- **React Native Safe Area Context**
- **React Native Web**

---

## 🔧 Cloud sync (optional)

Family sync is off unless both `EXPO_PUBLIC_SUPABASE_URL` and
`EXPO_PUBLIC_SUPABASE_ANON_KEY` are present. For local development, copy
`.env.example` to `.env.local` and restart with `npx expo start -c`.

For EAS builds the same two **public** values are already set in every build
profile's `env` block in `eas.json`, so no extra setup is needed before
`npx eas-cli build -p android --profile preview`.

## 💻 PC Cloud Backup (desktop app)

The desktop app runs a small local server and saves phone files into
`Documents/PC Cloud Backup` on the PC. Phone and PC must be on the same Wi-Fi.

### Run locally (development)
```bash
cd desktop
npm install
npm start
```
The desktop window shows the PC address and a 6 digit pair code. On the phone,
open **PC Cloud Storage** → **Backup to PC**, enter the address and code, then
tap **Backup**.

The backup folder is shown in the desktop window. Use **Change folder** to pick
any drive or folder. The app remembers this choice after restart.

After the first successful connect, the phone remembers the PC. When the app
opens again, new files upload automatically to the PC. You can still tap
**Backup** any time to run a manual backup.

Closing the desktop window does not stop the backup server. The app stays in
the PC tray, and the phone backup continues. Open the tray icon to show the
window again. Use **Quit PC Cloud Backup** in the tray menu to stop the server.

The installed app checks for updates automatically. When a new release is ready,
it asks to restart and install. One-time manual install of the first build with
the updater is needed; later releases update from the app.

### AI backup summary (optional, RouterPlus)
The desktop server can summarize the backup library with one AI call to
RouterPlus (`https://api.routerplus.com/v1`). It reads `ROUTERPLUS_API_KEY`
from the environment of the desktop app (see `.env.example`). The key stays on
the PC. Never put it in the phone app or add the `EXPO_PUBLIC_` prefix.

Before the first call, add at least $25 of credit at
https://app.routerplus.com/console/billing . Signup gives no free credit.
Then start the desktop app with the key set and call `POST /api/ai/summary`
with a paired device token or the pair code. If RouterPlus answers with
`insufficient_quota`, add credit; the app does not retry that call.
### Test the desktop server
```bash
cd desktop
npm test
```

### Publish a desktop release
Push a version tag. GitHub Actions builds the Windows installer and attaches it
to the GitHub Release.
```bash
git tag desktop-v0.1.0
git push origin desktop-v0.1.0
```
The installer file is named `PC-Cloud-Backup-Setup-<version>.exe`.

## 📄 License
MIT License


 ## 📄 Direct installable Android APK build trigger karna.
 🚀 npx eas-cli build -p android --profile preview --no-wait

 # Note: Agar aapko terminal me hi wait karna hai jab tak build complete na ho:
npx eas-cli build -p android --profile preview