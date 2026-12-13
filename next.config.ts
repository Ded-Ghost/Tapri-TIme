import os from "node:os";
import type { NextConfig } from "next";

/**
 * In development Next only trusts localhost. Phones on the same Wi-Fi open
 * the app through this PC's network IP, so trust every IPv4 address this
 * machine currently has (Wi-Fi, hotspot, LAN). Extra hosts, e.g. a tunnel
 * domain, can be added with DEV_ORIGINS=host1,host2.
 */
const lanHosts = Object.values(os.networkInterfaces())
  .flat()
  .filter((i): i is os.NetworkInterfaceInfo => Boolean(i && i.family === "IPv4" && !i.internal))
  .map((i) => i.address);
const extraHosts = (process.env.DEV_ORIGINS ?? "").split(",").map((h) => h.trim()).filter(Boolean);

/**
 * `npm run build:app` (scripts/build-app.mjs) sets CHAI_APP_BUILD=1: a static
 * export into out/ for the Android app, where everything runs on the phone.
 * Next 16 writes the export into distDir; out/ keeps it apart from `npm run dev`'s .next.
 */
const appBuild = process.env.CHAI_APP_BUILD === "1";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: false,
  allowedDevOrigins: [...lanHosts, "*.local", ...extraHosts],
  ...(appBuild ? { output: "export" as const, distDir: "out", images: { unoptimized: true } } : {}),
};

export default nextConfig;
