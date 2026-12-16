import { ShieldCheck, UserRound, Wallet, Zap } from "lucide-react";

const COPY = {
  login: {
    heading: "Your DonutSMP cash-out desk.",
    description:
      "Sign in to reach your linked Minecraft usernames, saved payout wallets and one-click payment commands.",
    points: [
      { icon: <Zap size={15} />, text: "Get an in-game payment command in a few clicks." },
      { icon: <Wallet size={15} />, text: "Saved LTC and SOL wallets — paste them once." },
      { icon: <ShieldCheck size={15} />, text: "Live payout tracking and private transaction history." },
    ],
  },
  signup: {
    heading: "Create your Ender's AutoSell account.",
    description:
      "Your account keeps your Minecraft usernames and payout wallets in one private place so every sale is quick.",
    points: [
      { icon: <UserRound size={15} />, text: "Link your DonutSMP usernames after signing up." },
      { icon: <Wallet size={15} />, text: "Save LTC and SOL payout wallets per username." },
      { icon: <Zap size={15} />, text: "Sell with one click whenever AutoSell is buying." },
    ],
  },
} as const;

export function AuthAside({ variant }: { variant: "login" | "signup" }) {
  const copy = COPY[variant];
  return (
    <div className="auth-intro">
      <p className="section-eyebrow">
        <span className="eyebrow-line" aria-hidden="true" /> Ender&apos;s AutoSell account
      </p>
      <h2 className="section-title">{copy.heading}</h2>
      <p className="section-desc">{copy.description}</p>
      <ul className="auth-intro-list">
        {copy.points.map((point) => (
          <li key={point.text}>
            <span className="auth-intro-icon" aria-hidden="true">
              {point.icon}
            </span>
            {point.text}
          </li>
        ))}
      </ul>
    </div>
  );
}
