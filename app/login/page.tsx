import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthAside } from "@/components/auth/AuthAside";
import { LoginForm } from "@/components/auth/LoginForm";
import { getCurrentAccount } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sign in — Ender's AutoSell",
  description: "Sign in to your Ender's AutoSell account to sell DonutSMP money and track your payouts.",
  robots: { index: false, follow: false },
};

export default async function LoginPage() {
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
        <AuthAside variant="login" />

        <div className="auth-card glass-card">
          <div className="auth-head">
            <span className="auth-logo" aria-hidden="true">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/ender-autosell.webp" alt="" width={52} height={52} decoding="async" />
            </span>
            <h1 className="auth-title">Welcome back</h1>
            <p className="auth-desc">
              Sign in to your Ender&apos;s AutoSell account to sell from your linked Minecraft usernames and follow
              your payouts.
            </p>
          </div>
          <LoginForm />
        </div>
      </div>
    </section>
  );
}
