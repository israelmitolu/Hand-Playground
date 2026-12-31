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

const title = "Hand Playground: hold fire, lightning or a wand in your hand";
const description = "Anime-style hand effects and a wand, from your webcam. Hand tracking runs in your browser; no video is uploaded.";

// The picture shared links show is app/opengraph-image.png (scripts/share-image.mjs).
export const metadata: Metadata = {
  metadataBase: new URL("https://lab.mitolu.dev"),
  title,
  description,
  // It also answers on its own vercel.app address; this is the one to share.
  alternates: { canonical: BASE_PATH },
  openGraph: { title, description, url: BASE_PATH, siteName: "Mitolu Lab", type: "website" },
  twitter: { card: "summary_large_image", title, description },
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
