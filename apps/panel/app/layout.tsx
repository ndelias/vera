import type { Metadata } from "next";
import localFont from "next/font/local";
import Link from "next/link";
import { CellField } from "@/components/CellField";
import { MotionToggle } from "@/components/MotionToggle";
import { Mark } from "@/components/Mark";
import { Nav, SubNav } from "@/components/Nav";
import "./globals.css";

// Dot-matrix display face for big numbers and short display lines only.
// Doto (OFL), Latin, shipped with the site (app/fonts/) so the build never
// depends on reaching Google Fonts. One variable file covers 700 and 900.
const doto = localFont({ src: "./fonts/doto-latin.woff2", weight: "700 900", variable: "--font-doto", display: "swap" });

const SITE = "https://vera-agent.vercel.app";
const DESCRIPTION =
  "Brings reviewers the parts of a pull request that matter, so AI-written code ships faster: the spots that need a person, a walkthrough of every change, design threads with screenshots, and sign-off. Free and open source, on your own key.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: "Vera · Review for the AI era", template: "%s · Vera" },
  description: DESCRIPTION,
  openGraph: {
    type: "website",
    siteName: "Vera",
    title: "Vera · Review for the AI era",
    description: DESCRIPTION,
    url: SITE,
    images: [{ url: "/brand/og.png", width: 1200, height: 630, alt: "Vera: Understood. Signed off. Shipped." }],
  },
  twitter: { card: "summary_large_image", title: "Vera · Review for the AI era", description: DESCRIPTION, images: ["/brand/og.png"] },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // Light only, whatever the visitor's system setting. The dark tokens stay
    // in globals.css under [data-theme="dark"] for a toggle later.
    <html lang="en" className={doto.variable} data-theme="light">
      <head>
        <link rel="preload" href="/fonts/instrument-sans-latin-400-normal.woff2" as="font" type="font/woff2" crossOrigin="" />
      </head>
      <body>
        <CellField />
        <header className="top">
          <Link href="/" className="brand">
            <Mark size={22} />
            vera
          </Link>
          <nav aria-label="Site">
            <Nav />
          </nav>
        </header>
        <div className="shell">
          <SubNav />
          <main>{children}</main>
        </div>
        <footer className="foot">
          <span>
            Vera, by Nahuel Delias. Free and open source. <a href="https://github.com/ndelias/vera">GitHub</a> ·{" "}
            <a href="https://www.npmjs.com/package/vera-agents">npm</a> ·{" "}
            <a href="https://github.com/marketplace/actions/vera-review">Marketplace</a> ·{" "}
            <Link href="/research">How Vera was built: the research</Link>
          </span>
          <MotionToggle />
        </footer>
      </body>
    </html>
  );
}
