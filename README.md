# Chai Maths ☕

One person scans the bill, everyone taps what they had, the server does the maths, and everyone pays their share over UPI.

## Run it
```bash
npm install
npm run dev        # http://localhost:3000  (phones on the same Wi-Fi: http://<your-ip>:3000)
npm test           # money engine, receipt parser, order matcher
npm run build && npm start   # production
```
Copy `.env.example` to `.env` to add a Gemini key (optional). Without one, receipts are read on the device with Tesseract and orders are matched by rules.

## Demo data (for showing the app)
Open **http://localhost:3000/demo** and tap **Load demo data**. That creates five friends (Sid, Rahul, Aman, Priya, Neha) in two groups, with a bill at every stage:

| Bill | Stage | What to show |
|---|---|---|
| Chai & Bun Maska at Raju Tapri (₹650) | Live claiming | Be **Sid**: claim the leftover Samosa Pav (or type "I had one samosa pav"), confirm, then **Finalise** to see the split and who owes whom |
| Maggi night at the hostel canteen (₹750) | Settling | As **Sid**, pay Neha with the UPI sheet and mark it sent. As **Neha**, confirm Aman's and Sid's payments. The bill settles itself |
| Sunday momos, Cutting chai, Late night parathas | Settled | History, insights, two people paying one bill |

- **Switching people:** use **Be Sid**, **Be Neha** and so on. If you had your own profile, **Switch back** restores it.
- **Live sync:** open two browsers (one incognito) as different friends to watch claims update in real time.
- **Starting over:** **Reset demo data** rebuilds everything. It only touches demo data.
- **Fake UPI IDs:** demo UPI IDs end in `@chaidemo`, so UPI apps refuse them and no money can move.
- **On a server:** demo mode is on in development. On a production server, set `DEMO_MODE=1` to enable it.

## Scanning
- **Sample bills:** these live in `public/samples/`. Start a new bill and tap one under **No bill handy? Try a sample**, or download one from `/demo` and upload it like a photo:
  - a thermal tapri print with GST
  - a restaurant bill with service charge and discount
  - a tilted, shadowed phone photo
- **Without a Gemini key:** Tesseract runs on the device. The photo is cleaned up first: the bill is cropped from the table and a local threshold handles shadows. The parser ignores the shop header (address, PIN code, phone, GSTIN), dates and times. It joins item names that wrap onto two lines and repairs misread round-offs from the printed total. **What the scanner read** shows the raw OCR text.
- **Measuring accuracy:** `npm run ocr:eval` runs the same pipeline on every sample and scores it against `scripts/samples/*.expected.json`. `npm run samples` regenerates the sample bills (needs Python + Pillow).
- **For real, crumpled or handwritten bills:** add a free Gemini key from Google AI Studio as `GEMINI_API_KEY`. Tesseract will always be weaker on rough photos.

## Android app (APK)
GitHub Actions builds an installable APK on every push to `main` that touches the app shell. You can also run **Actions → Android APK → Run workflow** by hand.

1. **Get the APK.** Open the repo's **Releases** page and download `chai-maths-N.apk` from the latest "Chai Maths for Android" release. Every run also keeps a copy under **Actions → the run → Artifacts**.
2. **Install it.** Open the file on the phone. Android asks once to allow installs from that app (Chrome, Files and so on).
3. **Start the server** on a laptop with `npm run dev` or `npm start`. It prints a line like `Phones on the same Wi-Fi: http://192.168.1.5:3000`.
4. **Connect.** Put the phone on the same Wi-Fi, open Chai Maths, and type that address. `192.168.1.5:3000` without `http://` works too. The app remembers the address. To switch servers later, use **Profile → Server → Change**.

How it works:
- **The app is a thin shell.** It is a Capacitor WebView that opens your Chai Maths server full screen, so the APK never needs rebuilding when the web app changes.
- **Building in the server address:** set a repository variable `CHAI_SERVER_URL` (Settings → Secrets and variables → Actions → Variables), or fill in **server_url** when running the workflow by hand. The app then skips the address screen on first launch.
- **Updates install over the old app.** The workflow signs every build with the same debug key, which it keeps in the Actions cache. If that cache expires (after 7 days unused), the next APK gets a new key, and Android will ask you to uninstall the old app first.
- **Login cookies over plain http** work because they are only marked `Secure` when the request came over https.
- **Sources:** `mobile/www/` holds the address screen, `capacitor.config.json` the shell settings, `android/` the generated project, and `.github/workflows/android.yml` the build.

## What's here
- `src/lib/engine`: integer-paise money engine. Handles largest-remainder rounding, units and shared claims, GST, service charge and discounts, equal tips, multiple payers and debt simplification.
- `src/lib/receipt`: OCR text-to-bill parser. `src/lib/client/scan.ts` handles image preprocessing, Gemini and the Tesseract fallback.
- `src/lib/interpret`: the offline order matcher. `server/gemini.ts` holds the Gemini scan and interpretation, validated against the bill.
- `server/`: one Node process running the REST API, Socket.IO and Next.js, with JSON-file storage.
- `docs/ARCHITECTURE.md`: design, workflows, and the Postgres/Prisma schema for later.

## Deploy
Use any host that runs a long-lived Node process (Render, Railway, Fly, a VPS). Run `npm run build`, then `npm start`, and mount a persistent disk at `DATA_DIR`. Vercel won't work, because it can't host Socket.IO.
