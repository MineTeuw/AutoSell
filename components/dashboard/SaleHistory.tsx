"use client";

import { CircleAlert, History, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiClientError, apiFetch } from "@/lib/client";
import type { LinkedIgn, PublicSale, SalesResponse } from "@/lib/types";
import { SaleCard } from "../SaleCard";

export function SaleHistory({
  igns,
  refreshSignal,
}: {
  igns: LinkedIgn[];
  /** Changes whenever a tracked order updates or the linked usernames change. */
  refreshSignal: string;
}) {
  const [filter, setFilter] = useState("all");
  const [sales, setSales] = useState<PublicSale[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  const activeFilter =
    filter !== "all" && igns.some((record) => record.ign.toLowerCase() === filter.toLowerCase())
      ? igns.find((record) => record.ign.toLowerCase() === filter.toLowerCase())?.ign ?? "all"
      : "all";

  const load = useCallback(
    async (mode: "initial" | "manual") => {
      const requestId = requestRef.current + 1;
      requestRef.current = requestId;
      if (mode === "manual") setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const query =
          activeFilter === "all"
            ? "/api/sales?limit=25"
            : `/api/sales?ign=${encodeURIComponent(activeFilter)}&limit=25`;
        const data = await apiFetch<SalesResponse>(query, { timeoutMs: 20_000 });
        if (requestRef.current !== requestId) return;
        setSales(Array.isArray(data.sales) ? data.sales : []);
      } catch (caught) {
        if (requestRef.current !== requestId) return;
        const message =
          caught instanceof ApiClientError && caught.status === 401
            ? "Your session has expired. Please sign in again."
            : caught instanceof Error
              ? caught.message
              : "Could not load transactions. Please try again.";
        setError(message);
        if (mode === "initial") setSales(null);
      } finally {
        if (requestRef.current === requestId) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [activeFilter],
  );

  useEffect(() => {
    void load("initial");
  }, [load, refreshSignal]);

  // If a username is unlinked while it is selected as the filter, fall back to "all".
  useEffect(() => {
    if (filter !== "all" && activeFilter === "all") setFilter("all");
  }, [activeFilter, filter]);

  const showEmpty = sales !== null && sales.length === 0 && !error;

  return (
    <section className="dash-block" id="history" aria-labelledby="dash-history-title">
      <div className="dash-block-head">
        <div>
          <h2 className="dash-block-title" id="dash-history-title">
            Your transactions
          </h2>
          <p className="dash-block-desc">Sales from your linked usernames. Only you can see this.</p>
        </div>
        <div className="dash-history-tools">
          <label className="sr-only" htmlFor="history-filter">
            Filter transactions by username
          </label>
          <select
            id="history-filter"
            className="dash-select"
            value={activeFilter}
            onChange={(event) => setFilter(event.target.value)}
            disabled={igns.length === 0}
          >
            <option value="all">All linked usernames</option>
            {igns.map((record) => (
              <option key={record.ign} value={record.ign}>
                {record.ign}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => void load("manual")}
            disabled={loading || refreshing}
          >
            <RefreshCw size={14} className={loading || refreshing ? "icon-spin" : ""} /> Refresh
          </button>
        </div>
      </div>

      {error ? (
        <div className="inline-alert alert-danger" role="alert" style={{ marginBottom: 14 }}>
          <CircleAlert size={18} />
          <div className="inline-alert-copy">
            <p className="inline-alert-title">Couldn&apos;t load your transactions</p>
            <p>{error}</p>
          </div>
          <button type="button" className="btn btn-ghost btn-xs" onClick={() => void load("manual")}>
            <RefreshCw size={13} /> Retry
          </button>
        </div>
      ) : null}

      {loading && sales === null ? (
        <div className="dash-history-skeleton" aria-hidden="true">
          {[0, 1, 2].map((key) => (
            <div className="sale-card glass-card" key={key}>
              <span className="skeleton skeleton-line" style={{ width: "40%" }} />
            </div>
          ))}
        </div>
      ) : null}

      {showEmpty ? (
        <div className="dash-empty dash-history-empty glass-card">
          <span className="dash-empty-icon" aria-hidden="true">
            <History size={24} />
          </span>
          <p className="dash-empty-title">
            {igns.length === 0
              ? "No linked usernames yet"
              : activeFilter === "all"
                ? "No transactions yet"
                : `No transactions for ${activeFilter} yet`}
          </p>
          <p className="dash-empty-desc">
            {igns.length === 0
              ? "Link a Minecraft account to start selling."
              : "Sales for your linked usernames will show up here."}
          </p>
          {igns.length === 0 ? (
            <Link href="/accounts" className="btn btn-primary btn-sm">
              Link an account
            </Link>
          ) : null}
        </div>
      ) : null}

      {sales !== null && sales.length > 0 ? (
        <div className="dash-history-list" aria-live="polite">
          {sales.map((sale) => (
            <SaleCard key={sale.id} sale={sale} />
          ))}
        </div>
      ) : null}
    </section>
  );
}
