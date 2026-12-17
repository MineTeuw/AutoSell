"use client";

import {
  Check,
  CircleAlert,
  Copy,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  UserRound,
} from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { apiFetch } from "@/lib/client";
import { copyText } from "@/lib/clipboard";
import { COIN_META, SUPPORTED_COINS } from "@/lib/constants";
import { formatDateTime, shortAddress } from "@/lib/format";
import type { Coin, LinkedIgn } from "@/lib/types";
import { CoinIcon } from "../CoinIcon";
import { useToast } from "../ToastProvider";
import { IgnLinkForm } from "./IgnLinkForm";

function scrollToForm(card: HTMLElement | null) {
  if (!card) return;
  window.setTimeout(() => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    card.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
  }, 60);
}

export function IgnManager({
  igns,
  onIgnsChanged,
}: {
  igns: LinkedIgn[];
  onIgnsChanged: (igns: LinkedIgn[]) => void;
}) {
  const { toast } = useToast();
  const formCardRef = useRef<HTMLDivElement | null>(null);

  // ----- List state -----------------------------------------------------------
  const [refreshing, setRefreshing] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [unlinkBusyFor, setUnlinkBusyFor] = useState<string | null>(null);
  const [coinBusyFor, setCoinBusyFor] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // ----- Add / edit target ----------------------------------------------------
  const [editingIgn, setEditingIgn] = useState<string | null>(null);
  const [editingCoin, setEditingCoin] = useState<Coin | null>(null);
  const [formVersion, setFormVersion] = useState(0);

  const refreshList = useCallback(async () => {
    setRefreshing(true);
    setListError(null);
    try {
      const data = await apiFetch<{ ok: true; igns: LinkedIgn[] }>("/api/igns", { timeoutMs: 15_000 });
      onIgnsChanged(Array.isArray(data.igns) ? data.igns : []);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Could not load your linked accounts.";
      setListError(message);
    } finally {
      setRefreshing(false);
    }
  }, [onIgnsChanged]);

  const resetTarget = useCallback(() => {
    setEditingIgn(null);
    setEditingCoin(null);
  }, []);

  const startAdd = () => {
    setEditingIgn(null);
    setEditingCoin(null);
    setFormVersion((value) => value + 1);
    scrollToForm(formCardRef.current);
  };

  const startEdit = (record: LinkedIgn, targetCoin?: Coin) => {
    setEditingIgn(record.ign);
    setEditingCoin(targetCoin ?? null);
    setFormVersion((value) => value + 1);
    scrollToForm(formCardRef.current);
  };

  const handleSaved = useCallback(async () => {
    await refreshList();
    resetTarget();
    setFormVersion((value) => value + 1);
  }, [refreshList, resetTarget]);

  // ----- Card actions ---------------------------------------------------------
  const handleUpdateCoin = async (record: LinkedIgn, nextCoin: Coin) => {
    if (coinBusyFor || unlinkBusyFor) return;
    if (!record.addresses?.[nextCoin]) {
      toast(`Add a ${COIN_META[nextCoin].name} wallet before making it the default.`, "info");
      return;
    }
    if (record.coin === nextCoin) return;
    setCoinBusyFor(record.ign);
    try {
      await apiFetch<{ ok: true }>(`/api/igns/${encodeURIComponent(record.ign)}/coin`, {
        method: "PUT",
        body: { coin: nextCoin.toLowerCase() },
        timeoutMs: 15_000,
      });
      await refreshList();
      toast(`${record.ign} will now pay out in ${nextCoin}.`, "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not update the payout coin.", "error");
    } finally {
      setCoinBusyFor(null);
    }
  };

  const handleUnlink = async (record: LinkedIgn) => {
    if (unlinkBusyFor || coinBusyFor) return;
    const confirmed = window.confirm(
      `Unlink ${record.ign}? This removes its wallet from AutoSell too. Linking it again will need a new payment.`,
    );
    if (!confirmed) return;
    setUnlinkBusyFor(record.ign);
    try {
      await apiFetch<{ ok: true }>(`/api/igns/${encodeURIComponent(record.ign)}`, {
        method: "DELETE",
        timeoutMs: 20_000,
      });
      if (editingIgn && editingIgn.toLowerCase() === record.ign.toLowerCase()) resetTarget();
      await refreshList();
      toast(`${record.ign} was unlinked from your account.`, "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not unlink that account.", "error");
    } finally {
      setUnlinkBusyFor(null);
    }
  };

  const handleCopy = async (key: string, text: string, label: string) => {
    const ok = await copyText(text);
    if (ok) {
      setCopiedKey(key);
      toast(`${label} copied.`, "success");
      window.setTimeout(() => setCopiedKey((current) => (current === key ? null : current)), 1800);
    } else {
      toast("Couldn't copy automatically — select the address and copy it manually.", "error");
    }
  };

  return (
    <section className="dash-block" id="usernames" aria-labelledby="dash-usernames-title">
      <div className="dash-block-head">
        <div>
          <h2 className="dash-block-title" id="dash-usernames-title">
            Linked Minecraft accounts
          </h2>
          <p className="dash-block-desc">Add accounts and payout wallets. Only you can see them.</p>
        </div>
        <div className="dash-history-tools">
          <button type="button" className="btn btn-primary btn-sm" onClick={startAdd}>
            <Plus size={14} /> Add account
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => void refreshList()}
            disabled={refreshing}
          >
            <RefreshCw size={14} className={refreshing ? "icon-spin" : ""} /> Refresh
          </button>
        </div>
      </div>

      {listError ? (
        <div className="inline-alert alert-danger" role="alert" style={{ marginBottom: 14 }}>
          <CircleAlert size={18} />
          <div className="inline-alert-copy">
            <p className="inline-alert-title">Couldn&apos;t refresh your accounts</p>
            <p>{listError}</p>
          </div>
        </div>
      ) : null}

      <div className="dash-manager">
        <div className="dash-ign-cards">
          {igns.length === 0 ? (
            <div className="dash-empty">
              <span className="dash-empty-icon" aria-hidden="true">
                <UserRound size={24} />
              </span>
              <p className="dash-empty-title">No linked accounts yet</p>
              <p className="dash-empty-desc">Use the form to link an account. New accounts need a payment first.</p>
              <button type="button" className="btn btn-primary btn-md" onClick={startAdd}>
                <Plus size={16} /> Add your first account
              </button>
            </div>
          ) : (
            igns.map((record) => {
              const isUnlinking = unlinkBusyFor === record.ign;
              const isCoinBusy = coinBusyFor === record.ign;
              return (
                <article className="dash-ign-card glass-card" key={record.ign}>
                  <div className="dash-ign-card-head">
                    <span className="dash-ign-avatar" aria-hidden="true">
                      {record.ign.slice(0, 1).toUpperCase()}
                    </span>
                    <div className="dash-ign-card-title">
                      <span className="dash-ign-card-name">{record.ign}</span>
                      <span className="dash-ign-card-sub">
                        {record.linkedAt ? `Linked ${formatDateTime(record.linkedAt)}` : "Linked to your account"}
                      </span>
                    </div>
                    <div className="dash-ign-card-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => startEdit(record)}
                        disabled={isUnlinking}
                      >
                        <Pencil size={13} /> Edit wallet
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs dash-danger-btn"
                        onClick={() => void handleUnlink(record)}
                        disabled={isUnlinking || isCoinBusy}
                      >
                        {isUnlinking ? <Loader2 size={13} className="icon-spin" /> : <Trash2 size={13} />}
                        {isUnlinking ? "Unlinking…" : "Unlink"}
                      </button>
                    </div>
                  </div>

                  <div className="dash-wallet-rows">
                    {SUPPORTED_COINS.map((candidate) => {
                      const wallet = record.addresses?.[candidate];
                      const isPreferred = record.coin === candidate;
                      const copyKey = `${record.ign}:${candidate}`;
                      return (
                        <div className="dash-wallet-row" key={candidate}>
                          <CoinIcon coin={candidate} size={28} />
                          <div className="dash-wallet-info">
                            <span className="dash-wallet-label">
                              {COIN_META[candidate].name} ({candidate}) {isPreferred ? "· default" : ""}
                            </span>
                            {wallet ? (
                              <span className="dash-wallet-address" title={wallet}>
                                {shortAddress(wallet, 14, 10)}
                              </span>
                            ) : (
                              <span className="dash-wallet-missing">No wallet saved</span>
                            )}
                          </div>
                          {wallet ? (
                            <>
                              <button
                                type="button"
                                className="btn btn-ghost btn-xs"
                                onClick={() => void handleUpdateCoin(record, candidate)}
                                disabled={isPreferred || isCoinBusy || isUnlinking}
                                title={isPreferred ? "Already the default payout coin" : `Pay out in ${candidate} by default`}
                              >
                                {isCoinBusy && !isPreferred ? (
                                  <Loader2 size={13} className="icon-spin" />
                                ) : isPreferred ? (
                                  <Check size={13} />
                                ) : null}
                                {isPreferred ? "Default" : `Use ${candidate}`}
                              </button>
                              <button
                                type="button"
                                className="copy-mini"
                                onClick={() => void handleCopy(copyKey, wallet, `${candidate} wallet`)}
                                aria-label={`Copy ${candidate} wallet address`}
                                title={`Copy ${candidate} wallet address`}
                              >
                                {copiedKey === copyKey ? <Check size={13} /> : <Copy size={13} />}
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-ghost btn-xs"
                              onClick={() => startEdit(record, candidate)}
                              disabled={isUnlinking}
                            >
                              <Plus size={13} /> Add
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </article>
              );
            })
          )}
        </div>

        <div className="dash-ign-form-card glass-card" ref={formCardRef}>
          <IgnLinkForm
            key={`${editingIgn ?? "new"}:${editingCoin ?? ""}:${formVersion}`}
            igns={igns}
            editingIgn={editingIgn}
            defaultCoin={editingCoin}
            onSaved={handleSaved}
            onCancel={editingIgn ? resetTarget : undefined}
          />
        </div>
      </div>
    </section>
  );
}
