// Builds the web app into out/ for the Android app: a static export that runs
// entirely on the phone (NEXT_PUBLIC_DEVICE_MODE=1). Then `npx cap sync android`.
import { spawnSync } from "node:child_process";

const ocr = spawnSync(process.execPath, ["scripts/copy-ocr.mjs"], { stdio: "inherit" });
if (ocr.status) process.exit(ocr.status);

const env = { ...process.env, CHAI_APP_BUILD: "1", NEXT_PUBLIC_DEVICE_MODE: "1", NEXT_TELEMETRY_DISABLED: "1" };
const r = spawnSync(process.execPath, ["node_modules/next/dist/bin/next", "build"], { stdio: "inherit", env });
process.exit(r.status ?? 1);
