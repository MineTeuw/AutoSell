"use client";

import { CircleAlert, Clock, Eye, EyeOff, Loader2, Lock, LogIn, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useCooldown } from "@/hooks/useCooldown";
import { ApiClientError, apiFetch, retryAfterSeconds } from "@/lib/client";

export function LoginForm() {
  const router = useRouter();
  const cooldown = useCooldown();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || cooldown.active) return;
    setError(null);

    const cleanUsername = username.trim();
    if (!cleanUsername || !password) {
      setError("Enter your username and password.");
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch<{ ok: true }>("/api/auth/login", {
        method: "POST",
        body: { username: cleanUsername, password },
        timeoutMs: 20_000,
      });
      router.replace("/dashboard");
      router.refresh();
    } catch (caught) {
      if (caught instanceof ApiClientError) {
        if (caught.status === 429 || caught.retryAfter !== null) {
          const wait = retryAfterSeconds(caught, 60);
          cooldown.start(wait);
          setError(
            caught.code === "account_locked"
              ? `Too many sign-in attempts. Please wait ${wait} seconds and try again.`
              : caught.message,
          );
        } else {
          setError(caught.message);
        }
      } else {
        setError("Could not sign in right now. Please try again.");
      }
      setSubmitting(false);
    }
  };

  return (
    <form className="auth-form" onSubmit={(event) => void handleSubmit(event)} noValidate>
      {error ? (
        <div className="auth-alert" role="alert">
          <CircleAlert size={17} />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="field">
        <label className="field-label" htmlFor="login-username">
          Username
        </label>
        <div className="auth-input-wrap">
          <div className="input-shell input-shell-lg">
            <span className="input-leading-icon" aria-hidden="true">
              <UserRound size={18} />
            </span>
            <input
              id="login-username"
              className="input-field"
              type="text"
              value={username}
              onChange={(event) => {
                setUsername(event.target.value.slice(0, 24));
                setError(null);
              }}
              placeholder="Your account username"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              maxLength={24}
              disabled={submitting}
              required
            />
          </div>
        </div>
      </div>

      <div className="field">
        <label className="field-label" htmlFor="login-password">
          Password
        </label>
        <div className="auth-input-wrap">
          <div className="input-shell input-shell-lg">
            <span className="input-leading-icon" aria-hidden="true">
              <Lock size={18} />
            </span>
            <input
              id="login-password"
              className="input-field"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(event) => {
                setPassword(event.target.value.slice(0, 128));
                setError(null);
              }}
              placeholder="Your password"
              autoComplete="current-password"
              maxLength={128}
              disabled={submitting}
              required
            />
          </div>
          <button
            type="button"
            className="auth-eye"
            onClick={() => setShowPassword((value) => !value)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            title={showPassword ? "Hide password" : "Show password"}
          >
            {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        </div>
      </div>

      <button type="submit" className="btn btn-primary btn-lg auth-submit" disabled={submitting || cooldown.active}>
        {submitting ? (
          <>
            <Loader2 size={18} className="icon-spin" /> Signing in…
          </>
        ) : cooldown.active ? (
          <>
            <Clock size={18} /> Try again in {cooldown.remaining}s
          </>
        ) : (
          <>
            <LogIn size={18} /> Sign in
          </>
        )}
      </button>

      <p className="auth-security">
        <Lock size={13} /> Protected by rate limiting and account lockout after repeated failed attempts.
      </p>

      <div className="auth-foot">
        <span>
          New to Ender&apos;s AutoSell? <Link href="/signup">Create an account</Link>
        </span>
        <span>
          Just browsing? <Link href="/">Back to home</Link>
        </span>
      </div>
    </form>
  );
}
