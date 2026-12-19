"use client";

import { ChevronDown, CircleHelp, MessageCircleQuestion } from "lucide-react";
import { useState } from "react";
import { DISCORD_URL } from "@/lib/constants";
import { DiscordIcon } from "./Brand";

const FAQS: Array<{ question: string; answer: string }> = [
  {
    question: "How does Ender's AutoSell work?",
    answer:
      "Create a free account, link the Minecraft username you'll pay from together with your Litecoin (LTC) or Solana (SOL) payout wallet, then choose how many DonutSMP coins you want to sell. AutoSell gives you an exact in-game /pay command. Once you run it in DonutSMP from your linked username, AutoSell detects the payment and sends crypto to your saved wallet. You can follow every stage in your dashboard tracker.",
  },
  {
    question: "Do I need an account?",
    answer:
      "Yes. Selling requires a free Ender's AutoSell account so we know which Minecraft usernames and payout wallets belong to you. Your account keeps your linked usernames private — nobody else can see them — and saves your active orders and transaction history in your dashboard. Use a unique password and never share it with anyone; crypto sent to the wrong address cannot be reversed.",
  },
  {
    question: "Can other people see my Minecraft username or sales?",
    answer:
      "No. Your linked Minecraft usernames and your transaction history are only visible to you when signed in to your account. The public homepage only shows anonymous recent payouts — the coin, amount and time — and never usernames or account details.",
  },
  {
    question: "Which cryptocurrencies can I receive?",
    answer:
      "AutoSell pays out in Litecoin (LTC) and Solana (SOL). Availability is shown live from AutoSell's status: one coin can be paused while the other is still buying, so check the live stats and your dashboard before you start.",
  },
  {
    question: "Can I buy DonutSMP coins with crypto?",
    answer:
      "Yes. Quick Buy at /buy uses AutoBuy to create a real crypto invoice for the exact Minecraft username you enter, with no website account required. You pick a coin offered in the live status (or choose a coin on the payment page when paying with 'any' crypto), send crypto up to the invoice maximum before its timer expires, and follow confirmation and in-game delivery live. Never pay an expired invoice or more than the invoice max.",
  },
  {
    question: "How much does it cost and what rate do I get?",
    answer:
      "The current exchange rate is shown live at the top of the page and again before you pay. The estimated payout is based on that rate, the coin's indicative price and any network fee AutoSell reports. The final crypto amount is calculated by AutoSell when your payout is processed, and the exact crypto amount and transaction hash appear in your dashboard tracker and transaction history.",
  },
  {
    question: "Why is AutoSell asking me to verify my IGN?",
    answer:
      "To stop someone else from linking or changing the payout wallet on an IGN that isn't theirs. If your IGN is already registered on AutoSell (or the wallet is being changed), AutoSell may ask you to send a small verification payment from that exact IGN in DonutSMP. The code is shown on your dashboard with its own /pay command and is valid for 30 minutes. It is a verification payment, not a sale. Selling stays locked until the verification succeeds.",
  },
  {
    question: "What if I want to sell more than the maximum?",
    answer:
      "Each in-game payment has a limit, shown live on the page (for example, Litecoin has a lower per-payment cap than Solana). Enter any larger amount and AutoSell will split it into the fewest even payments that each fit inside the limit. You pay payment 1 first; once AutoSell confirms it, your tracker gives you the next payment's command, and so on until every part is paid. Never send more than the stated amount in a single payment.",
  },
  {
    question: "What if AutoSell stops buying, or my payment isn't credited?",
    answer:
      "If AutoSell pauses buying (shop offline, shop full, out of stock, network down or switched off), selling is disabled and any open payment command is locked with a warning — don't pay until buying resumes. If you already paid, keep your dashboard open: it updates automatically and shows held, refunding, refunded, rejected, unregistered, below-minimum or duplicate states honestly. For anything unresolved, open a ticket in our Discord with your sale ID and payment details — never share your account password.",
  },
];

export function Faq() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <section className="section faq-section" id="faq">
      <div className="container">
        <div className="faq-layout">
          <div className="faq-intro">
            <p className="section-eyebrow">
              <span className="eyebrow-line" aria-hidden="true" /> FAQ
            </p>
            <h2 className="section-title">
              Questions? <span className="gradient-text">We&apos;ve got answers.</span>
            </h2>
            <p className="section-desc">
              Everything you need to know about selling or buying DonutSMP coins with Ender&apos;s AutoSell — from
              accounts and rates to Quick Buy invoices, verification and payouts.
            </p>

            <div className="faq-help glass-card">
              <span className="faq-help-icon" aria-hidden="true">
                <MessageCircleQuestion size={22} />
              </span>
              <div>
                <h3>Still need help?</h3>
                <p>Our community can help you check a payment, a held order or a verification.</p>
                <a href={DISCORD_URL} target="_blank" rel="noopener noreferrer" className="btn btn-discord btn-sm">
                  <DiscordIcon size={16} /> Ask in Discord
                </a>
              </div>
            </div>
          </div>

          <div className="faq-list glass-card">
            {FAQS.map((item, index) => {
              const open = openIndex === index;
              const panelId = `faq-panel-${index}`;
              const buttonId = `faq-button-${index}`;
              return (
                <div className={`faq-item ${open ? "faq-item-open" : ""}`} key={item.question}>
                  <h3 className="faq-question-wrap">
                    <button
                      type="button"
                      id={buttonId}
                      className="faq-question"
                      aria-expanded={open}
                      aria-controls={panelId}
                      onClick={() => setOpenIndex(open ? null : index)}
                    >
                      <span className="faq-q-icon" aria-hidden="true">
                        <CircleHelp size={17} />
                      </span>
                      <span className="faq-q-text">{item.question}</span>
                      <span className="faq-chevron" aria-hidden="true">
                        <ChevronDown size={18} />
                      </span>
                    </button>
                  </h3>
                  <div
                    id={panelId}
                    role="region"
                    aria-labelledby={buttonId}
                    className="faq-answer"
                    hidden={!open}
                  >
                    <p>{item.answer}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
