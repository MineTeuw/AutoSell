"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { LayoutDashboard, LogOut, Menu, X, Zap } from "lucide-react";
import { useEffect, useState } from "react";
import { getLiveSummary } from "@/lib/autosell";
import { apiFetch } from "@/lib/client";
import { DISCORD_URL } from "@/lib/constants";
import { DiscordIcon, Logo } from "./Brand";
import { useStatus } from "./StatusProvider";

export interface NavAccount {
  id: string;
  username: string;
}

const NAV_LINKS = [
  { href: "/#home", label: "Home" },
  { href: "/#how-it-works", label: "How it works" },
  { href: "/#faq", label: "FAQ" },
];

export function Navbar({ account }: { account: NavAccount | null }) {
  const { status, connection } = useStatus();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const live = getLiveSummary(connection, status);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await apiFetch("/api/auth/logout", { method: "POST", timeoutMs: 12_000 });
    } catch {
      // Even if the request failed, return the visitor to a safe page.
    }
    setOpen(false);
    setLoggingOut(false);
    router.push("/");
    router.refresh();
  };

  return (
    <header className="navbar">
      <div className="container navbar-inner">
        <Logo />

        <nav className="nav-links" aria-label="Main navigation">
          {NAV_LINKS.map((link) => (
            <Link key={link.href} href={link.href} className="nav-link">
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="nav-actions">
          <a
            href={DISCORD_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-discord btn-sm nav-discord"
          >
            <DiscordIcon size={17} />
            <span>Discord</span>
          </a>
          <div className={`live-pill live-${live.tone}`} title="Live AutoSell API connection status">
            <span className="live-dot" aria-hidden="true" />
            <span className="live-pill-label">{live.label}</span>
          </div>

          {account ? (
            <>
              <Link href="/sell" className="btn btn-primary btn-sm nav-auth nav-dashboard">
                <Zap size={15} />
                <span>Quick sell</span>
              </Link>
              <Link href="/dashboard" className="btn btn-ghost btn-sm nav-auth nav-logout">
                <LayoutDashboard size={15} />
                <span>Dashboard</span>
              </Link>
              <button
                type="button"
                className="btn btn-ghost btn-sm nav-auth nav-logout"
                onClick={() => void handleLogout()}
                disabled={loggingOut}
              >
                <LogOut size={15} />
                <span>{loggingOut ? "Signing out…" : "Log out"}</span>
              </button>
            </>
          ) : (
            <>
              <Link href="/login" className="btn btn-ghost btn-sm nav-auth nav-signin">
                Sign in
              </Link>
              <Link href="/signup" className="btn btn-primary btn-sm nav-auth nav-signup">
                Create account
              </Link>
            </>
          )}

          <button
            type="button"
            className="nav-toggle"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            aria-controls="mobile-menu"
            onClick={() => setOpen((value) => !value)}
          >
            {open ? <X size={21} /> : <Menu size={21} />}
          </button>
        </div>
      </div>

      {open ? (
        <div className="mobile-menu" id="mobile-menu">
          <div className="container mobile-menu-inner">
            <nav className="mobile-links" aria-label="Mobile navigation">
              {NAV_LINKS.map((link) => (
                <Link key={link.href} href={link.href} className="mobile-link" onClick={() => setOpen(false)}>
                  {link.label}
                </Link>
              ))}
              {account ? (
                <>
                  <Link href="/sell" className="mobile-link" onClick={() => setOpen(false)}>
                    Quick sell
                  </Link>
                  <Link href="/accounts" className="mobile-link" onClick={() => setOpen(false)}>
                    Linked accounts
                  </Link>
                  <Link href="/transactions" className="mobile-link" onClick={() => setOpen(false)}>
                    Transactions
                  </Link>
                  <Link href="/dashboard" className="mobile-link" onClick={() => setOpen(false)}>
                    Dashboard
                  </Link>
                </>
              ) : null}
            </nav>
            <div className="mobile-menu-actions">
              <div className={`live-pill live-${live.tone}`}>
                <span className="live-dot" aria-hidden="true" />
                <span>{live.label}</span>
              </div>
              <a
                href={DISCORD_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-discord btn-sm"
                onClick={() => setOpen(false)}
              >
                <DiscordIcon size={17} />
                Discord
              </a>
              {account ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void handleLogout()}
                  disabled={loggingOut}
                >
                  <LogOut size={15} /> {loggingOut ? "Signing out…" : "Log out"}
                </button>
              ) : (
                <>
                  <Link href="/login" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>
                    Sign in
                  </Link>
                  <Link href="/signup" className="btn btn-primary btn-sm" onClick={() => setOpen(false)}>
                    Create account
                  </Link>
                </>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </header>
  );
}
