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

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: false,
  allowedDevOrigins: [...lanHosts, "*.local", ...extraHosts],
};

export default nextConfig;
