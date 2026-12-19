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

// ---------------------------------------------------------------------------
// AutoBuy (Quick Buy) — buying DonutSMP coins with crypto
// ---------------------------------------------------------------------------

export interface AutoBuyCoin {
  /** Ticker value reported by AutoBuy (for example "LTC" or "any"). */
  coin: string;
  /** Stable identifier to send back when creating an order (for example "litecoin:LTC"). */
  key: string;
  name: string;
  network: string | null;
  /** Whether AutoBuy reports the coin as online; null when it does not say. */
  online: boolean | null;
  note: string | null;
}

export interface AutoBuyStatus {
  ok: true;
  selling: boolean;
  reason: string | null;
  message: string | null;
  rateUsdPerBillion: number | null;
  rateText: string | null;
  stockRaw: number | null;
  stockText: string | null;
  maxPerInvoiceRaw: number | null;
  maxPerInvoiceText: string | null;
  minPaymentUsd: number | null;
  overMax: string | null;
  defaultCoin: string | null;
  coins: AutoBuyCoin[];
  note: string | null;
  at: string | null;
  fetchedAt: string;
}

export interface AutoBuyReceived {
  amount: number | null;
  usd: number | null;
  confirmations: number | null;
  confirmationsRequired: number | null;
  txHash: string | null;
  txUrl: string | null;
}

export interface AutoBuyDelivery {
  expectedRaw: number | null;
  deliveredRaw: number | null;
  owedRaw: number | null;
  deliveredText: string | null;
}

export interface AutoBuyRefund {
  state: string | null;
  dueUsd: number | null;
  dueAmount: number | null;
  refundedAt: string | null;
}

export interface PublicAutoBuyOrder {
  id: string;
  ign: string;
  status: string;
  statusRaw: string | null;
  message: string | null;
  coin: string;
  anyCoin: boolean;
  address: string | null;
  /** Fixed amount in the invoice coin when the buyer requested one, otherwise null. */
  amount: number | null;
  invoiceUrl: string | null;
  maxRaw: number | null;
  maxText: string | null;
  maxUsd: number | null;
  rateUsdPerBillion: number | null;
  expiresAt: string | null;
  received: AutoBuyReceived;
  delivery: AutoBuyDelivery;
  refund: AutoBuyRefund | null;
  createdAt: string | null;
  paidAt: string | null;
  completedAt: string | null;
  updatedAt: string | null;
}

export interface AutoBuyOrderResponse {
  ok: true;
  order: PublicAutoBuyOrder;
  /** Server clock at the time of the response, used to keep the expiry countdown honest. */
  serverNow: string;
}
