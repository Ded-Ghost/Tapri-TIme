import type { Metadata, Viewport } from "next";
import { Kalam, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { MAKER } from "@/lib/maker";

const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-jakarta" });
const kalam = Kalam({ subsets: ["latin"], weight: ["400", "700"], variable: "--font-kalam" });

export const metadata: Metadata = {
  title: "Chai Maths",
  description: "Scan one bill. Everyone picks what they had. Settle over UPI.",
  applicationName: "Chai Maths",
  authors: [{ name: MAKER }],
  creator: MAKER,
};
export const viewport: Viewport = { themeColor: "#a8612f", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${jakarta.variable} ${kalam.variable}`}>
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
