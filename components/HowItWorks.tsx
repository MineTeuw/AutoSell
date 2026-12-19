"use client";

import { ArrowRight, CheckCircle2, Coins, Gamepad2, ShoppingCart, UserRound, Wallet } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

const STEPS: Array<{
  number: string;
  icon: ReactNode;
  title: string;
  description: string;
  points: string[];
}> = [
  {
    number: "01",
    icon: <UserRound size={22} />,
    title: "Create your private account",
    description:
      "Sign up with a username and password, then link the DonutSMP username you'll pay from and save your payout wallet. Your linked usernames are only visible to you when signed in.",
    points: ["Usernames never shown publicly", "Saved LTC & SOL payout wallets"],
  },
  {
    number: "02",
    icon: <Coins size={22} />,
    title: "Pick a username, coin and amount",
    description:
      "Choose a linked username, Litecoin or Solana, and enter how many DonutSMP coins you want to sell. We show the live rate, limits and an estimated payout before anything happens.",
    points: ["Live rate, limits and fees", "Large amounts split automatically"],
  },
  {
    number: "03",
    icon: <Wallet size={22} />,
    title: "Pay in game, get crypto",
    description:
      "Copy the exact /pay command AutoSell gives you and run it in DonutSMP from your linked username. Your dashboard tracker follows the payment and shows your transaction hash as soon as crypto is sent.",
    points: ["Payment detected automatically", "Tracked live in your dashboard"],
  },
];

export function HowItWorks({ signedIn = false }: { signedIn?: boolean }) {
  return (
    <section className="section how-section" id="how-it-works">
      <div className="container">
        <div className="section-head">
          <p className="section-eyebrow">
            <span className="eyebrow-line" aria-hidden="true" /> How it works
          </p>
          <h2 className="section-title">
            From in-game money to crypto in <span className="gradient-text">three steps.</span>
          </h2>
          <p className="section-desc">
            Create your account, link your Minecraft username and payout wallet once, and AutoSell handles the lookup,
            limits and payout for you. Want coins instead? Quick Buy lets you buy DonutSMP coins with crypto — no
            account needed.
          </p>
        </div>

        <div className="how-grid">
          {STEPS.map((step, index) => (
            <div className="how-item" key={step.number}>
              <article className="how-card glass-card">
                <div className="how-card-top">
                  <span className="how-icon" aria-hidden="true">
                    {step.icon}
                  </span>
                  <span className="how-number" aria-hidden="true">
                    {step.number}
                  </span>
                </div>
                <h3 className="how-title">{step.title}</h3>
                <p className="how-desc">{step.description}</p>
                <ul className="how-points">
                  {step.points.map((point) => (
                    <li key={point}>
                      <CheckCircle2 size={15} /> {point}
                    </li>
                  ))}
                </ul>
              </article>
              {index < STEPS.length - 1 ? (
                <span className="how-connector" aria-hidden="true">
                  <ArrowRight size={18} />
                </span>
              ) : null}
            </div>
          ))}
        </div>

        <div className="how-callout how-buy-callout glass-card">
          <div className="how-callout-icon" aria-hidden="true">
            <ShoppingCart size={22} />
          </div>
          <div>
            <h3>Want to buy DonutSMP coins with crypto?</h3>
            <p>
              <strong>Quick Buy</strong> uses AutoBuy to create a real crypto invoice for your exact Minecraft
              username. Pick an offered coin, pay up to the invoice maximum before the timer expires, and follow
              delivery live — no website account required.
            </p>
          </div>
          <Link href="/buy" className="btn btn-primary btn-md how-callout-btn">
            Open Quick Buy <ArrowRight size={16} />
          </Link>
        </div>

        <div className="how-callout glass-card">
          <div className="how-callout-icon" aria-hidden="true">
            <Gamepad2 size={22} />
          </div>
          <div>
            <h3>Important: pay from the exact IGN linked to your account</h3>
            <p>
              AutoSell matches every in-game payment to a linked IGN. Payments sent from a different account, or with
              an amount that doesn&apos;t match your command, may not be credited. Always copy the command from your
              own dashboard tracker and double-check your saved payout wallet before paying.
            </p>
          </div>
          <Link
            href={signedIn ? "/sell" : "/signup"}
            className="btn btn-ghost btn-md how-callout-btn"
          >
            {signedIn ? "Start a sale" : "Create your account"} <ArrowRight size={16} />
          </Link>
        </div>
      </div>
    </section>
  );
}
