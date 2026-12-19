"use client";

import Link from "next/link";
import { getLiveSummary } from "@/lib/autosell";
import { DISCORD_URL } from "@/lib/constants";
import { DiscordIcon, Logo } from "./Brand";
import { useStatus } from "./StatusProvider";

export function Footer({ signedIn = false }: { signedIn?: boolean }) {
  const { status, connection } = useStatus();
  const live = getLiveSummary(connection, status);
  const year = new Date().getFullYear();

  const apiText =
    connection === "live"
      ? live.tone === "live"
        ? "API connected · AutoSell is buying"
        : `API connected · ${live.label.replace("Live · ", "")}`
      : connection === "connecting"
        ? "API connection: connecting…"
        : connection === "reconnecting"
          ? "API connection: reconnecting…"
          : "API connection: offline";

  return (
    <footer className="footer">
      <div className="container">
        <div className="footer-top">
          <div className="footer-brand">
            <Logo />
            <p className="footer-tagline">
              Ender&apos;s AutoSell — sell your DonutSMP balance for Litecoin or Solana, or buy DonutSMP coins with
              crypto through Quick Buy.
            </p>
            <div className={`footer-api live-${live.tone}`}>
              <span className="live-dot" aria-hidden="true" />
              <span>{apiText}</span>
            </div>
          </div>

          <div className="footer-col">
            <h3 className="footer-heading">Explore</h3>
            <Link href="/#home" className="footer-link">
              Home
            </Link>
            <Link href="/#how-it-works" className="footer-link">
              How it works
            </Link>
            <Link href="/#faq" className="footer-link">
              FAQ
            </Link>
            <Link href="/buy" className="footer-link">
              Quick Buy
            </Link>
          </div>

          <div className="footer-col">
            <h3 className="footer-heading">Account</h3>
            {signedIn ? (
              <>
                <Link href="/sell" className="footer-link">
                  Quick sell
                </Link>
                <Link href="/accounts" className="footer-link">
                  Linked accounts
                </Link>
                <Link href="/transactions" className="footer-link">
                  Transactions
                </Link>
                <Link href="/dashboard" className="footer-link">
                  Dashboard
                </Link>
              </>
            ) : (
              <>
                <Link href="/login" className="footer-link">
                  Sign in
                </Link>
                <Link href="/signup" className="footer-link">
                  Create account
                </Link>
              </>
            )}
            <a href={DISCORD_URL} target="_blank" rel="noopener noreferrer" className="footer-link footer-discord">
              <DiscordIcon size={16} />
              Discord community
            </a>
            <p className="footer-note">
              Need help? Open a ticket in our Discord with your sale or Quick Buy order ID — never share your account
              password.
            </p>
          </div>
        </div>

        <div className="footer-bottom">
          <p className="footer-copy">
            © {year} Ender&apos;s AutoSell. All rights reserved. Not affiliated with Mojang Studios, Microsoft or
            DonutSMP.
          </p>
          <p className="footer-credit">
            Made by <span>Ender</span>
          </p>
        </div>
      </div>
    </footer>
  );
}
