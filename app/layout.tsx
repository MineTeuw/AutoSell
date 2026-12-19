import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Manrope, Space_Grotesk } from "next/font/google";
import type { ReactNode } from "react";
import { Footer } from "@/components/Footer";
import { Navbar } from "@/components/Navbar";
import { StatusProvider } from "@/components/StatusProvider";
import { ToastProvider } from "@/components/ToastProvider";
import { getCurrentAccount } from "@/lib/server/auth";
import "./styles/base.css";
import "./styles/sell.css";
import "./styles/tracker.css";
import "./styles/sections.css";
import "./styles/auth.css";
import "./styles/dashboard.css";
import "./styles/buy.css";
import "./styles/responsive.css";

const manrope = Manrope({
  subsets: ["latin"],
  variable: "--font-manrope",
  display: "swap",
});

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space-grotesk",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Ender's AutoSell — Sell or Buy DonutSMP Coins With Crypto",
  description:
    "Create your Ender's AutoSell account, link your DonutSMP usernames and sell your balance for Litecoin (LTC) or Solana (SOL) directly to your wallet — or buy DonutSMP coins with crypto through Quick Buy with live invoices and delivery tracking.",
  applicationName: "Ender's AutoSell",
  keywords: [
    "Ender's AutoSell",
    "AutoSell",
    "DonutSMP",
    "DonutSMP AutoSell",
    "sell DonutSMP money",
    "sell DonutSMP coins",
    "buy DonutSMP coins",
    "DonutSMP to crypto",
    "Quick Buy",
    "AutoBuy",
    "Minecraft crypto",
    "Litecoin",
    "Solana",
  ],
  authors: [{ name: "Ender" }],
  creator: "Ender",
  icons: {
    icon: "/ender-autosell.webp",
    apple: "/ender-autosell.webp",
  },
  openGraph: {
    title: "Ender's AutoSell — Sell or Buy DonutSMP Coins With Crypto",
    description:
      "Link your DonutSMP usernames and sell your balance for Litecoin or Solana — or buy DonutSMP coins with crypto through Quick Buy. Live rates, secure accounts, real-time tracking.",
    siteName: "Ender's AutoSell",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Ender's AutoSell — Sell or Buy DonutSMP Coins With Crypto",
    description:
      "Link your DonutSMP usernames and sell your balance for Litecoin or Solana — or buy DonutSMP coins with crypto through Quick Buy. Live rates, secure accounts, real-time tracking.",
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  themeColor: "#080B12",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  let account = null;
  try {
    account = await getCurrentAccount();
  } catch {
    account = null;
  }
  const navAccount = account ? { id: account.id, username: account.username } : null;

  return (
    <html lang="en" className={`${manrope.variable} ${spaceGrotesk.variable} ${jetbrainsMono.variable}`}>
      <body>
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        <ToastProvider>
          <StatusProvider>
            <div className="site-shell">
              <div className="site-ambient" aria-hidden="true" />
              <Navbar account={navAccount} />
              <main id="main">{children}</main>
              <Footer signedIn={Boolean(account)} />
            </div>
          </StatusProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
