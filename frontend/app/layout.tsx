import type { Metadata, Viewport } from "next";
import { Be_Vietnam_Pro, Bricolage_Grotesque, IBM_Plex_Mono } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

/**
 * **Every family here must list the `vietnamese` subset, and it is not optional.**
 *
 * `next/font/google` emits `@font-face` rules only for the subsets named here,
 * and Google cuts Vietnamese as a *separate* file — U+0102-0103, U+0110-0111,
 * U+1EA0-1EF9 and U+20AB. Asking for `["latin"]` alone is not a degraded
 * Vietnamese, it is no Vietnamese at all: every tone-marked vowel and the ₫ sign
 * silently fell back to whatever the operating system had. It went unnoticed for
 * as long as it did because the fallback renders *something* — "Ca Huế trên
 * sông Hương" was three faces in one line, and every amount on the budget page
 * had a system-font ₫ glued to a webfont number.
 *
 * Two of the three variable names are historical and stay that way on purpose.
 * They are wired to `--font-sans` / `--font-mono` / `--font-display` in
 * `globals.css`, and roughly fifty components name those; renaming them would be
 * a repo-wide edit that changes nothing anybody can see. `--font-bricolage`
 * happens to be accurate again.
 */

// Body. Drawn by Vietnamese designers, so `ế` `ộ` `ữ` — a tone mark stacked on
// a vowel mark — is the starting condition rather than a retrofit. Humanist and
// round where Geist was a neo-grotesque; the app's fine register runs at 11–13px
// and the taller x-height survives it better.
const sans = Be_Vietnam_Pro({
  variable: "--font-geist-sans",
  subsets: ["latin", "latin-ext", "vietnamese"],
  weight: ["400", "500", "600", "700"],
});

// **The money font, not a code font.** `.tabular` in globals.css applies
// `font-mono`, so this face renders every amount, date, day count and countdown
// in the product — about fifty call sites. Monospaced by construction, so the
// column alignment in BalancePanel and SpendMeter does not depend on a `tnum`
// OpenType feature surviving Google's API.
const mono = IBM_Plex_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin", "latin-ext", "vietnamese"],
  weight: ["400", "500", "600"],
});

// Display face — trip names and page headings only. Used with restraint.
//
// This was Fraunces, a serif, and a serif is what dated the product: warm cream
// neutrals under a serif display face read as a 1970s travel poster, and the
// neutrals were already fixed for that reason. A grotesque was the other half of
// it. Bricolage has enough character in its wide cut to stay distinct from
// Be Vietnam Pro in the body, which is the whole job of a display face — a
// second geometric sans would have made the hierarchy vanish.
//
// `opsz` is why this is one family rather than two: optical sizing is automatic,
// so a 32px trip name gets the display cut and a `text-base` CardTitle gets the
// text cut, with no per-size tuning. `wdth` is asked for so the axis exists;
// nothing pins it, and its default of 100 is the widest cut. Nothing pins
// anything now — the SOFT/WONK block that used to sit in globals.css was
// Fraunces-only and went with it.
const display = Bricolage_Grotesque({
  variable: "--font-bricolage",
  subsets: ["latin", "latin-ext", "vietnamese"],
  axes: ["opsz", "wdth"],
});

export const metadata: Metadata = {
  title: {
    default: "GoGoTravel",
    template: "%s · GoGoTravel",
  },
  description:
    "Plan a group trip together — one timeline, one map, one budget, no group chat archaeology.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // The Android address bar. Keep it equal to --background in globals.css.
  themeColor: "#f6f7f9",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${sans.variable} ${mono.variable} ${display.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {children}
        <Toaster position="top-center" />
      </body>
    </html>
  );
}
