import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthAside } from "@/components/auth/AuthAside";
import { SignupForm } from "@/components/auth/SignupForm";
import { getCurrentAccount } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Create account — Ender's AutoSell",
  description:
    "Create your free Ender's AutoSell account, link your DonutSMP usernames and sell your balance for Litecoin or Solana.",
  robots: { index: false, follow: false },
};

export default async function SignupPage() {
  let account = null;
  try {
    account = await getCurrentAccount();
  } catch {
    account = null;
  }
  if (account) redirect("/dashboard");

  return (
    <section className="auth-section">
      <div className="container auth-wrap">
        <AuthAside variant="signup" />

        <div className="auth-card glass-card">
          <div className="auth-head">
            <span className="auth-logo" aria-hidden="true">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/ender-autosell.webp" alt="" width={52} height={52} decoding="async" />
            </span>
            <h1 className="auth-title">Create your account</h1>
            <p className="auth-desc">
              One private account for your linked Minecraft usernames, saved payout wallets and transaction history.
            </p>
          </div>
          <SignupForm />
        </div>
      </div>
    </section>
  );
}
