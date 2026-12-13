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

## What's here
- `src/lib/engine`: integer-paise money engine. Handles largest-remainder rounding, units and shared claims, GST, service charge and discounts, equal tips, multiple payers and debt simplification.
- `src/lib/receipt`: OCR text-to-bill parser. `src/lib/client/scan.ts` handles image preprocessing, Gemini and the Tesseract fallback.
- `src/lib/interpret`: the offline order matcher. `server/gemini.ts` holds the Gemini scan and interpretation, validated against the bill.
- `server/`: one Node process running the REST API, Socket.IO and Next.js, with JSON-file storage.
- `docs/ARCHITECTURE.md`: design, workflows, and the Postgres/Prisma schema for later.

## Deploy
Use any host that runs a long-lived Node process (Render, Railway, Fly, a VPS). Run `npm run build`, then `npm start`, and mount a persistent disk at `DATA_DIR`. Vercel won't work, because it can't host Socket.IO.
