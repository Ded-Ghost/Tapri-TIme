# Chai Maths ☕

One person scans the bill, everyone taps what they had, the app does the maths, and everyone pays their share over UPI.

Designed and built by **Sid**.

- **Android app:** works on its own, with no account and no server. Scan a bill, add the friends you ate with, pick who had what, send each friend their share on WhatsApp or SMS, and settle with UPI QR codes. A separate demo, with a sample gang and bills at every stage, is one tap away and easy to leave.
- **Live mode (optional):** run the server on a laptop, and each friend picks on their own phone in real time.

## Run it
```bash
npm install
npm run dev        # http://localhost:3000  (phones on the same Wi-Fi: http://<your-ip>:3000)
npm test           # money engine, receipt parser, order matcher
npm run build && npm start   # production
npm run build:app            # the Android app's web build (out/), synced into android/
```
Copy `.env.example` to `.env` to add a Gemini key (optional). Without one, receipts are read on the device with Tesseract and orders are matched by rules.

## Demo data (for showing the app)
Open **http://localhost:3000/?page=demo** (or, in the Android app, tap **Try the demo** on the first screen) and tap **Start the demo**. That creates five friends (Sid, Rahul, Aman, Priya, Neha) in two groups, with a bill at every stage:

| Bill | Stage | What to show |
|---|---|---|
| Chai & Bun Maska at Raju Tapri (₹650) | Live claiming | Be **Sid**: claim the leftover Samosa Pav (or type "I had one samosa pav"), confirm, then **Finalise** to see the split and who owes whom |
| Maggi night at the hostel canteen (₹750) | Settling | As **Sid**, pay Neha with the UPI sheet and mark it sent. As **Neha**, confirm Aman's and Sid's payments. The bill settles itself |
| Sunday momos, Cutting chai, Late night parathas | Settled | History, insights, two people paying one bill |

- **Switching people:** tap **Switch** in the demo bar, then **Be Sid**, **Be Neha** and so on.
- **Leaving:** tap **Exit demo** in the bar at the top of any screen. It takes you back to your own profile (or the welcome screen), and on a phone it clears the demo data.
- **Live sync:** open two browsers (one incognito) as different friends to watch claims update in real time.
- **Starting over:** **Reset demo data** rebuilds everything. It only touches demo data.
- **Fake UPI IDs:** demo UPI IDs end in `@chaidemo`, so UPI apps refuse them and no money can move.
- **On a server:** demo mode is on in development. On a production server, set `DEMO_MODE=1` to enable it.

## Scanning
- **Sample bills:** these live in `public/samples/`. Start a new bill and tap one under **No bill handy? Try a sample**, or download one from the demo page (`/?page=demo`) and upload it like a photo:
  - a thermal tapri print with GST
  - a restaurant bill with service charge and discount
  - a tilted, shadowed phone photo
- **Without a Gemini key:** Tesseract runs on the device. The photo is cleaned up first: the bill is cropped from the table and a local threshold handles shadows. The parser ignores the shop header (address, PIN code, phone, GSTIN), dates and times. It joins item names that wrap onto two lines and repairs misread round-offs from the printed total. **What the scanner read** shows the raw OCR text.
- **Measuring accuracy:** `npm run ocr:eval` runs the same pipeline on every sample and scores it against `scripts/samples/*.expected.json`. `npm run samples` regenerates the sample bills (needs Python + Pillow).
- **For real, crumpled or handwritten bills:** add a free Gemini key from Google AI Studio as `GEMINI_API_KEY`. Tesseract will always be weaker on rough photos.

## Android app (APK)
<img src="docs/android-download-qr.png" alt="QR code: download the latest Chai Maths APK" width="160" align="right">

**Scan the QR with your phone's camera** to download the newest build. The link behind it is https://github.com/Ded-Ghost/Tapri-TIme/releases/latest/download/chai-maths.apk, and it always points at the latest release.

1. **Install it.** Open the downloaded `chai-maths.apk`.
   - If Android says installs from this source aren't allowed, tap **Settings**, turn on **Allow from this source**, and go back.
   - Play Protect may warn about an unknown app, because this build isn't from the Play Store. Tap **More details → Install anyway**.
2. **Open Chai Maths.** Start with your name, or tap **Try the demo** to look around first. Everything runs on the phone.

What works on the phone alone:
- **Scanning:** the bill is read on the phone by a text reader that ships inside the app, so it works offline too.
- **Friends without the app:** add them to a gang; tap their face on a bill to pick what they had.
- **Settling:** **Send** opens WhatsApp, SMS or any app on the share sheet with a friend's items, exact amount and the UPI ID to pay, so they get their share without the app. **Collect** shows your UPI QR, with the amount filled in, for a friend to scan; **Pay** opens GPay, PhonePe or Paytm.
- **Your UPI ID:** tap **My QR** in the profile and pick a screenshot of your UPI app's "my QR" code to fill it in.
- **Live with friends' phones:** **Profile → Live with friends' phones** connects to a Chai Maths server on the same Wi-Fi (`npm run dev` prints the address). **This phone** goes back.

How it's built:
- **One codebase, two homes.** The app's rules live in `src/lib/core`. The server runs them for live mode (`server/api.ts`); the Android app runs the same code in the page and keeps the data in the phone's storage (`src/lib/client/device.ts`).
- **The APK** is a Capacitor WebView around a static export of the web app (`npm run build:app` writes `out/`, then syncs it into `android/`). Every screen is on one page and picked by the query string (`/?bill=…`), because the app serves the same `index.html` for every path.
- **Payment links:** `upi://` links open UPI apps through a small native hook (`ExternalLinksPlugin.java`).
- **Builds:** GitHub Actions builds a signed release APK on every push to `main` and publishes it on the **Releases** page (`.github/workflows/android.yml`). Each build gets a higher version number, so it installs over the last one.
- **Regenerating the QR:** run `node scripts/make-download-qr.mjs [owner/repo]`, for example after a fork.

### Signing key (do this once, before sharing the app)
Phones only accept an update signed with the same key as the installed app. Add the key as two repository secrets (**Settings → Secrets and variables → Actions → New repository secret**):
- `ANDROID_KEYSTORE_BASE64`: the keystore file, base64-encoded.
- `ANDROID_KEYSTORE_PASSWORD`: its password.

To make a key, run `keytool -genkeypair -keystore release.p12 -storetype PKCS12 -alias chaimaths -keyalg RSA -keysize 3072 -validity 10950`, then base64-encode the file. Keep the file safe and out of the repo. Without the secrets, builds use a key kept in the Actions cache, which is lost after 7 days without a build; after that, installed apps must be uninstalled before updating.

## What's here
- `src/lib/core`: the app's rules (who may do what, bill states, demo data), shared by the server and the Android app.
- `src/lib/engine`: integer-paise money engine. Handles largest-remainder rounding, units and shared claims, GST, service charge and discounts, equal tips, multiple payers and debt simplification.
- `src/lib/receipt`: OCR text-to-bill parser. `src/lib/client/scan.ts` handles image preprocessing, Gemini and the Tesseract fallback.
- `src/lib/interpret`: the offline order matcher. `server/gemini.ts` holds the Gemini scan and interpretation, validated against the bill.
- `src/views`: the screens. `src/app/page.tsx` picks one from the query string.
- `server/`: one Node process running the REST API, Socket.IO and Next.js, with JSON-file storage.
- `docs/ARCHITECTURE.md`: design, workflows, and the Postgres/Prisma schema for later.

## Deploy
Use any host that runs a long-lived Node process (Render, Railway, Fly, a VPS). Run `npm run build`, then `npm start`, and mount a persistent disk at `DATA_DIR`. Vercel won't work, because it can't host Socket.IO.

## Credits
© 2026 Sid. Chai Maths, its code and its design are Sid's original work. All rights reserved: please ask before reusing them.
