export type Coin = "LTC" | "SOL";

export type CoinReason =
  | "offline"
  | "full"
  | "out_of_stock"
  | "network_down"
  | "autosell_off"
  | string;

export interface CoinStatus {
  coin: Coin;
  name: string;
  buying: boolean;
  reason: CoinReason | null;
  message: string | null;
  minRaw: number;
  maxRaw: number;
  minText: string | null;
  maxText: string | null;
  /** Network/payout fee in USD, or null when AutoSell reports no fee. */
  feeUsd: number | null;
  /** Indicative USD value of one coin, derived server-side from treasury data. Never invented. */
  priceUsd: number | null;
}

export interface PublicStatus {
  ok: true;
  buying: boolean;
  reason: CoinReason | null;
  message: string | null;
  payTo: string | null;
  rateUsdPerBillion: number;
  rateText: string | null;
  minRaw: number;
  maxRaw: number;
  minText: string | null;
  maxText: string | null;
  overMaxAction: string | null;
  coins: CoinStatus[];
  at: string | null;
  fetchedAt: string;
}

export type IgnAddresses = Partial<Record<Coin, string>>;

export interface LinkedIgn {
  ign: string;
  coin: Coin;
  payoutAddress: string;
  addresses: IgnAddresses;
  proven: boolean;
  linkedAt: string | null;
}

export interface PendingVerification {
  ign: string;
  code: string;
  payTo: string | null;
  coin: string | null;
  expiresAt: string | null;
}

export interface IgnLookupResponse {
  ok: true;
  registered: boolean;
  record: LinkedIgn | null;
  pending: PendingVerification | null;
  at: string;
}

export interface VerificationInfo {
  code: string;
  payTo: string | null;
  command: string;
  expiresInSec: number;
  expiresAt: string | null;
}

/**
 * Payment-based verification: the IGN is registered on AutoSell with the chosen wallet, but it is
 * only linked to the website account once a real in-game payment from that IGN is seen.
 */
export interface PaymentVerificationInfo {
  ign: string;
  coin: Coin;
  payTo: string;
  amountRaw: number;
  command: string;
  expiresInSec: number;
  expiresAt: string;
}

export type RegistrationOutcome =
  | { kind: "registered"; ign: string }
  | { kind: "verification_required"; verification: VerificationInfo }
  | { kind: "error"; code: string; message: string };

export type SaleStatus =
  | "processing"
  | "paid"
  | "held"
  | "unregistered"
  | "below_minimum"
  | "refunding"
  | "refunded"
  | "rejected"
  | "duplicate"
  | string;

export interface PublicSale {
  id: number;
  ign: string;
  amountRaw: number;
  amountText: string | null;
  usd: number | null;
  rateUsdPerBillion: number | null;
  status: SaleStatus;
  statusRaw: string | null;
  message: string | null;
  coin: string;
  cryptoAmount: number | null;
  payoutAddressMasked: string | null;
  txHash: string | null;
  txUrl: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface SalesResponse {
  ok: true;
  sales: PublicSale[];
  latestId?: number;
}

export interface SaleResponse {
  ok: true;
  sale: PublicSale;
}

/**
 * Response from POST /api/sell (our server route) when AutoSell confirms it is buying.
 * `command` is the exact string returned by AutoSell, e.g. "/pay Pengu313 <amount>".
 */
export interface SellInstructionResponse {
  ok: true;
  buying: true;
  payTo: string;
  command: string;
  minRaw: number;
  maxRaw: number;
  maxWhy: string | null;
  overMaxAction: string | null;
  coin: Coin;
  payoutAddress: string;
  rateUsdPerBillion: number | null;
  feeUsd: number | null;
  validForSec: number;
  message: string | null;
  baselineLastSaleId: number;
  receivedAt: string;
}

export interface SellBlocked {
  ok?: boolean;
  buying: false;
  reason: CoinReason | null;
  message: string | null;
  error?: string;
}

export type SellResponse = SellInstructionResponse | SellBlocked;

export interface ActivityPayout {
  id: number;
  coin: string;
  amountRaw: number;
  usd: number | null;
  cryptoAmount: number | null;
  createdAt: string | null;
}

export interface ActivityResponse {
  ok: true;
  payouts: ActivityPayout[];
  at: string;
}

export interface PaymentPlan {
  groupId: string;
  totalRaw: number;
  parts: number[];
  index: number;
}

export interface TrackedOrder {
  id: string;
  /** ISO timestamp when AutoSell returned the instruction. */
  createdAt: string;
  ign: string;
  coin: Coin;
  amountRaw: number;
  payoutAddress: string;
  payTo: string;
  command: string;
  rawCommand: string;
  validForSec: number;
  expiresAt: number;
  baselineLastSaleId: number;
  cursor: number;
  saleId: number | null;
  sale: PublicSale | null;
  plan: PaymentPlan | null;
  lastPolledAt: number | null;
  pollError: string | null;
}
