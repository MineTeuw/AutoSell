"use client";

import { CircleAlert, Clock, Eye, EyeOff, Loader2, Lock, UserPlus, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useCooldown } from "@/hooks/useCooldown";
import { ApiClientError, apiFetch, retryAfterSeconds } from "@/lib/client";

const USERNAME_REGEX = /^[A-Za-z0-9_]{3,24}$/;

export function SignupForm() {
  const router = useRouter();
  const cooldown = useCooldown();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cleanUsername = username.trim();
  const usernameFormatOk = USERNAME_REGEX.test(cleanUsername);
  const usernameHintError =
    cleanUsername.length > 0 && !usernameFormatOk
      ? "Use 3–24 letters, numbers or underscores."
      : null;
  const longEnough = password.length >= 10;
  const matches = password.length > 0 && password === confirm;
  const notSameAsUsername =
    password.length > 0 && cleanUsername.length > 0 && password.toLowerCase() !== cleanUsername.toLowerCase();

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || cooldown.active) return;
    setError(null);

    if (!cleanUsername) {
      setError("Choose a username.");
      return;
    }
    if (!usernameFormatOk) {
      setError("Usernames must be 3–24 characters using only letters, numbers and underscores.");
      return;
    }
    if (password.length < 10) {
      setError("Passwords must be at least 10 characters long.");
      return;
    }
    if (password.length > 128) {
      setError("Passwords can be at most 128 characters long.");
      return;
    }
    if (password !== confirm) {
      setError("The passwords you entered don't match.");
      return;
    }
    if (password.toLowerCase() === cleanUsername.toLowerCase()) {
      setError("Your password cannot be the same as your username.");
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch<{ ok: true }>("/api/auth/signup", {
        method: "POST",
        body: { username: cleanUsername, password },
        timeoutMs: 25_000,
      });
      router.replace("/dashboard");
      router.refresh();
    } catch (caught) {
      if (caught instanceof ApiClientError) {
        if (caught.status === 429 || caught.retryAfter !== null) {
          const wait = retryAfterSeconds(caught, 60);
          cooldown.start(wait);
          setError(caught.message);
        } else {
          setError(caught.message);
        }
      } else {
        setError("Could not create your account right now. Please try again.");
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
        <div className="field-label-row">
          <label className="field-label" htmlFor="signup-username">
            Username
          </label>
          <span className="field-label-meta">3–24 characters</span>
        </div>
        <div className="auth-input-wrap">
          <div className={`input-shell input-shell-lg ${usernameHintError ? "input-error" : usernameFormatOk ? "input-valid" : ""}`}>
            <span className="input-leading-icon" aria-hidden="true">
              <UserRound size={18} />
            </span>
            <input
              id="signup-username"
              className="input-field"
              type="text"
              value={username}
              onChange={(event) => {
                setUsername(event.target.value.replace(/\s+/g, "").slice(0, 24));
                setError(null);
              }}
              placeholder="e.g. EnderFan_42"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              maxLength={24}
              disabled={submitting}
              aria-invalid={Boolean(usernameHintError)}
              required
            />
          </div>
        </div>
        {usernameHintError ? (
          <p className="field-error">
            <CircleAlert size={14} /> {usernameHintError}
          </p>
        ) : (
          <p className="field-hint">Letters, numbers and underscores only. Other players can never see this.</p>
        )}
      </div>

      <div className="field">
        <div className="field-label-row">
          <label className="field-label" htmlFor="signup-password">
            Password
          </label>
          <span className="field-label-meta">At least 10 characters</span>
        </div>
        <div className="auth-input-wrap">
          <div className="input-shell input-shell-lg">
            <span className="input-leading-icon" aria-hidden="true">
              <Lock size={18} />
            </span>
            <input
              id="signup-password"
              className="input-field"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(event) => {
                setPassword(event.target.value.slice(0, 128));
                setError(null);
              }}
              placeholder="Choose a strong password"
              autoComplete="new-password"
              maxLength={128}
              disabled={submitting}
              required
            />
          </div>
          <button
            type="button"
            className="auth-eye"
            onClick={() => setShowPassword((value) => !value)}
            aria-label={showPassword ? "Hide passwords" : "Show passwords"}
            title={showPassword ? "Hide passwords" : "Show passwords"}
          >
            {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        </div>
      </div>

      <div className="field">
        <label className="field-label" htmlFor="signup-confirm">
          Confirm password
        </label>
        <div className="auth-input-wrap">
          <div className={`input-shell input-shell-lg ${confirm.length > 0 && !matches ? "input-error" : matches ? "input-valid" : ""}`}>
            <span className="input-leading-icon" aria-hidden="true">
              <Lock size={18} />
            </span>
            <input
              id="signup-confirm"
              className="input-field"
              type={showPassword ? "text" : "password"}
              value={confirm}
              onChange={(event) => {
                setConfirm(event.target.value.slice(0, 128));
                setError(null);
              }}
              placeholder="Type your password again"
              autoComplete="new-password"
              maxLength={128}
              disabled={submitting}
              required
            />
          </div>
        </div>
      </div>

      <ul className="auth-rules" aria-label="Password requirements">
        <li className={`auth-rule ${longEnough ? "is-met" : ""}`}>
          <span className="auth-rule-dot" aria-hidden="true" /> At least 10 characters
        </li>
        <li className={`auth-rule ${matches ? "is-met" : ""}`}>
          <span className="auth-rule-dot" aria-hidden="true" /> Both passwords match
        </li>
        <li className={`auth-rule ${notSameAsUsername ? "is-met" : ""}`}>
          <span className="auth-rule-dot" aria-hidden="true" /> Different from your username
        </li>
      </ul>

      <button type="submit" className="btn btn-primary btn-lg auth-submit" disabled={submitting || cooldown.active}>
        {submitting ? (
          <>
            <Loader2 size={18} className="icon-spin" /> Creating your account…
          </>
        ) : cooldown.active ? (
          <>
            <Clock size={18} /> Try again in {cooldown.remaining}s
          </>
        ) : (
          <>
            <UserPlus size={18} /> Create account
          </>
        )}
      </button>

      <p className="auth-security">
        <Lock size={13} /> Passwords are hashed with scrypt and never stored or shown in plain text.
      </p>

      <div className="auth-foot">
        <span>
          Already have an account? <Link href="/login">Sign in</Link>
        </span>
        <span>
          Just browsing? <Link href="/">Back to home</Link>
        </span>
      </div>
    </form>
  );
}
