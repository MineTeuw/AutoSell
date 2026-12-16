"use client";

import { ArrowRight, ShieldCheck, Timer, Users } from "lucide-react";
import { DISCORD_URL } from "@/lib/constants";
import { DiscordIcon } from "./Brand";

export function DiscordCta() {
  return (
    <section className="section discord-section" aria-labelledby="discord-cta-title">
      <div className="container">
        <div className="discord-card">
          <div className="discord-glow discord-glow-one" aria-hidden="true" />
          <div className="discord-glow discord-glow-two" aria-hidden="true" />
          <div className="discord-pattern" aria-hidden="true" />

          <div className="discord-copy">
            <span className="discord-eyebrow">
              <span className="discord-eyebrow-dot" aria-hidden="true" /> Ender&apos;s AutoSell support
            </span>
            <h2 className="discord-title" id="discord-cta-title">
              Need help? Join our Discord community.
            </h2>
            <p className="discord-desc">
              Payment stuck on held? Verification not confirming? Open a ticket or ask in our Discord — include your
              sale ID so we can help faster. Never share your account password with anyone.
            </p>

            <div className="discord-actions">
              <a
                href={DISCORD_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-discord btn-lg discord-main-btn"
              >
                <DiscordIcon size={21} /> Join the Discord <ArrowRight size={18} />
              </a>
              <span className="discord-url">discord.gg/pedrojava</span>
            </div>

            <ul className="discord-perks">
              <li>
                <Timer size={15} /> Fast ticket support for held or missing payouts
              </li>
              <li>
                <Users size={15} /> Help with username verification and wallet updates
              </li>
              <li>
                <ShieldCheck size={15} /> Live updates when AutoSell is paused or back
              </li>
            </ul>
          </div>

          <div className="discord-visual" aria-hidden="true">
            <div className="discord-bubble discord-bubble-one">
              <span className="discord-avatar">
                <DiscordIcon size={19} />
              </span>
              <div>
                <p className="discord-bubble-name">Ender&apos;s AutoSell</p>
                <p className="discord-bubble-text">Payment confirmed — crypto sent! Check your explorer link.</p>
              </div>
            </div>
            <div className="discord-bubble discord-bubble-two">
              <span className="discord-avatar discord-avatar-alt">
                <Users size={18} />
              </span>
              <div>
                <p className="discord-bubble-name">Community</p>
                <p className="discord-bubble-text">Need a hand? Drop your sale ID in a ticket.</p>
              </div>
            </div>
            <div className="discord-orbit discord-orbit-one" />
            <div className="discord-orbit discord-orbit-two" />
            <div className="discord-big-icon">
              <DiscordIcon size={72} />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
