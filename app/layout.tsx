import type { Metadata } from "next";
import { IBM_Plex_Mono, Manrope } from "next/font/google";

import { Providers } from "./providers";
import { MotionLayer } from "./components/MotionLayer";
import "./globals.css";
import "./guard.css";
import "./glass.css";
import "./app.css";

const sans = Manrope({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Weir",
  description:
    "Stop orders for Solana tokens. Devnet build. The test tokens are worth zero.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>
        <MotionLayer />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}