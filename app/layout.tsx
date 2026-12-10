import type { Metadata, Viewport } from "next";
import { Schibsted_Grotesk } from "next/font/google";
import localFont from "next/font/local";
import { BASE_PATH } from "@/lib/base";
import { EARLY_SCRIPT } from "@/lib/early";
import { WORLDS } from "@/lib/effects";
import "./globals.css";

// next/font fetches at build time and self-hosts; no font request leaves the page at runtime.
const sans = Schibsted_Grotesk({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
// Dela Gothic One is a Japanese font: from next/font/google it brings 36 KB of
// gzipped CSS (a rule per slice of its characters). Only its Latin slice is used.
const display = localFont({ src: "./fonts/DelaGothicOne-latin.woff2", weight: "400", variable: "--font-poster", display: "swap" });

export const metadata: Metadata = {
  title: "Hand Playground: hold fire and lightning in your hand",
  description: "Anime-style hand effects from your webcam: Rasengan, fire, Chidori. Hand tracking runs in your browser; no video is uploaded.",
  // It also answers on its own vercel.app address; this is the one to share.
  alternates: { canonical: `https://labs.mitolu.dev${BASE_PATH}` },
};

export const viewport: Viewport = {
  themeColor: WORLDS.rasengan.disc,
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The script below may set data-early on <html> before React sees it.
    <html lang="en" className={`${sans.variable} ${display.variable}`} suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: EARLY_SCRIPT }} />
        {children}
      </body>
    </html>
  );
}
