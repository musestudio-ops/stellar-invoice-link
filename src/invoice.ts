/**
 * Stellar invoice-link core logic.
 *
 * A freelancer creates an invoice (amount in XLM or a Stellar asset,
 * destination account, memo = invoice id). The app produces:
 *  1. a shareable link encoding the invoice (URL fragment, no server), and
 *  2. a SEP-0007 `web+stellar:pay` URI any Stellar wallet can open.
 *
 * Payment verification queries Horizon for a payment operation to the
 * destination with the invoice memo and amount >= invoice amount.
 * All functions here are pure except verifyPayment, which takes an
 * injectable fetch so tests never touch the network.
 */

export interface Invoice {
  id: string;
  destination: string; // Stellar account G...
  amount: string; // decimal string, e.g. "25.5"
  assetCode: string; // "XLM" or e.g. "USDC"
  assetIssuer?: string; // required for non-native assets
  description: string;
  dueDate?: string; // ISO date
  createdAt: string; // ISO timestamp
}

export const XLM_PER_INR_FALLBACK = 0; // no FX here; amounts are in asset units

const ACCOUNT_RE = /^G[A-Z2-7]{55}$/;
const AMOUNT_RE = /^(0|[1-9][0-9]*)(\.[0-9]{1,7})?$/;

export function isValidAccount(account: string): boolean {
  return ACCOUNT_RE.test(account ?? "");
}

export function validateInvoice(inv: Invoice): string[] {
  const errors: string[] = [];
  if (!inv.id?.trim()) errors.push("invoice id is required");
  if (inv.id && inv.id.length > 28) errors.push("invoice id must be <= 28 chars (Stellar text memo limit)");
  if (!isValidAccount(inv.destination)) errors.push("destination must be a Stellar account (G... 56 chars)");
  if (!AMOUNT_RE.test(inv.amount ?? "") || Number(inv.amount) <= 0) errors.push("amount must be a positive decimal with up to 7 places");
  if (!inv.assetCode?.trim()) errors.push("asset code is required");
  if (inv.assetCode && inv.assetCode !== "XLM") {
    if (!inv.assetIssuer || !isValidAccount(inv.assetIssuer)) errors.push("non-XLM assets require a valid issuer account");
    if (inv.assetCode.length > 12) errors.push("asset code must be <= 12 chars");
  }
  if (!inv.description?.trim()) errors.push("description is required");
  return errors;
}

/** SEP-0007 pay URI: web+stellar:pay?destination=...&amount=...&memo=... */
export function buildSep7Uri(inv: Invoice): string {
  const errors = validateInvoice(inv);
  if (errors.length) throw new Error(`Invalid invoice: ${errors.join("; ")}`);
  const params = new URLSearchParams({
    destination: inv.destination,
    amount: inv.amount,
    memo: inv.id,
    memo_type: "text",
    msg: inv.description.slice(0, 300),
  });
  if (inv.assetCode !== "XLM") {
    params.set("asset_code", inv.assetCode);
    params.set("asset_issuer", inv.assetIssuer ?? "");
  }
  return `web+stellar:pay?${params.toString()}`;
}

/** Shareable link: invoice JSON in the URL fragment (never sent to a server). */
export function buildShareLink(baseUrl: string, inv: Invoice): string {
  const errors = validateInvoice(inv);
  if (errors.length) throw new Error(`Invalid invoice: ${errors.join("; ")}`);
  const encoded = base64UrlEncode(JSON.stringify(inv));
  return `${baseUrl.replace(/\/$/, "")}/#pay=${encoded}`;
}

export function parseShareLink(url: string): Invoice {
  const match = url.match(/#pay=([A-Za-z0-9_-]+)/);
  if (!match) throw new Error("No invoice found in link");
  const inv = JSON.parse(base64UrlDecode(match[1])) as Invoice;
  const errors = validateInvoice(inv);
  if (errors.length) throw new Error(`Invalid invoice in link: ${errors.join("; ")}`);
  return inv;
}

export function base64UrlEncode(text: string): string {
  const b64 = typeof Buffer !== "undefined"
    ? Buffer.from(text, "utf8").toString("base64")
    : btoa(String.fromCharCode(...new TextEncoder().encode(text)));
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlDecode(data: string): string {
  const b64 = data.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  if (typeof Buffer !== "undefined") return Buffer.from(padded, "base64").toString("utf8");
  const binary = atob(padded);
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

export interface PaymentRecord {
  txHash: string;
  amount: string;
  assetCode: string;
  memo: string | null;
  createdAt: string;
}

export interface VerifyResult {
  paid: boolean;
  payment: PaymentRecord | null;
  checkedAt: string;
}

type FetchLike = (url: string) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

/**
 * Verify payment via Horizon: fetch recent payments to the destination,
 * then match on memo (invoice id), asset, and amount >= invoice amount.
 * Network selection: testnet default; pass mainnet Horizon for production.
 */
export async function verifyPayment(
  inv: Invoice,
  opts: { horizonUrl?: string; fetchFn?: FetchLike } = {},
): Promise<VerifyResult> {
  const horizon = (opts.horizonUrl ?? "https://horizon-testnet.stellar.org").replace(/\/$/, "");
  const fetchFn: FetchLike = opts.fetchFn ?? ((url: string) => fetch(url));
  const url = `${horizon}/accounts/${inv.destination}/payments?limit=100&order=desc`;
  const res = await fetchFn(url);
  if (!res.ok) return { paid: false, payment: null, checkedAt: new Date().toISOString() };
  const body = (await res.json()) as {
    _embedded?: { records?: Array<Record<string, unknown>> };
  };
  const records = body._embedded?.records ?? [];
  for (const r of records) {
    if (r.type !== "payment" && r.type !== "path_payment_strict_receive" && r.type !== "path_payment_strict_send") continue;
    if (r.to !== inv.destination) continue;
    const assetCode = r.asset_type === "native" ? "XLM" : String(r.asset_code ?? "");
    if (assetCode !== inv.assetCode) continue;
    if (inv.assetCode !== "XLM" && r.asset_issuer !== inv.assetIssuer) continue;
    if (Number(r.amount) < Number(inv.amount)) continue;
    const memo = await fetchMemo(horizon, String(r.transaction_hash ?? ""), fetchFn);
    if (memo !== inv.id) continue;
    return {
      paid: true,
      payment: {
        txHash: String(r.transaction_hash),
        amount: String(r.amount),
        assetCode,
        memo,
        createdAt: String(r.created_at ?? ""),
      },
      checkedAt: new Date().toISOString(),
    };
  }
  return { paid: false, payment: null, checkedAt: new Date().toISOString() };
}

async function fetchMemo(horizon: string, txHash: string, fetchFn: FetchLike): Promise<string | null> {
  if (!txHash) return null;
  const res = await fetchFn(`${horizon}/transactions/${txHash}`);
  if (!res.ok) return null;
  const tx = (await res.json()) as Record<string, unknown>;
  return typeof tx.memo === "string" ? tx.memo : null;
}

export function formatInvoiceSummary(inv: Invoice): string {
  const asset = inv.assetCode === "XLM" ? "XLM" : `${inv.assetCode} (issuer ${inv.assetIssuer})`;
  return [
    `Invoice ${inv.id}: ${inv.amount} ${asset}`,
    `Pay to: ${inv.destination}`,
    `Memo (required): ${inv.id}`,
    inv.dueDate ? `Due: ${inv.dueDate}` : null,
    `For: ${inv.description}`,
  ].filter(Boolean).join("\n");
}
