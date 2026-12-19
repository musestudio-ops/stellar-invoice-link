import { describe, expect, it } from "vitest";
import {
  buildSep7Uri,
  buildShareLink,
  formatInvoiceSummary,
  parseShareLink,
  validateInvoice,
  verifyPayment,
  type Invoice,
} from "../src/invoice.js";

const DEST = "G" + "A".repeat(55);
const ISSUER = "G" + "B".repeat(55);

function sample(overrides: Partial<Invoice> = {}): Invoice {
  return {
    id: "INV-2026-001",
    destination: DEST,
    amount: "25.5",
    assetCode: "XLM",
    description: "Landing page design",
    createdAt: "2026-12-20T00:00:00.000Z",
    ...overrides,
  };
}

describe("validateInvoice", () => {
  it("accepts a well-formed XLM invoice", () => {
    expect(validateInvoice(sample())).toEqual([]);
  });
  it("rejects a bad destination account", () => {
    expect(validateInvoice(sample({ destination: "not-an-account" })).join(" ")).toMatch(/destination/);
  });
  it("rejects non-positive and over-precise amounts", () => {
    expect(validateInvoice(sample({ amount: "0" })).join(" ")).toMatch(/amount/);
    expect(validateInvoice(sample({ amount: "1.12345678" })).join(" ")).toMatch(/amount/);
  });
  it("requires an issuer for non-XLM assets", () => {
    expect(validateInvoice(sample({ assetCode: "USDC" })).join(" ")).toMatch(/issuer/);
    expect(validateInvoice(sample({ assetCode: "USDC", assetIssuer: ISSUER }))).toEqual([]);
  });
  it("enforces the 28-char memo limit on invoice ids", () => {
    expect(validateInvoice(sample({ id: "X".repeat(29) })).join(" ")).toMatch(/28 chars/);
  });
});

describe("SEP-0007 URI", () => {
  it("builds a pay URI with memo = invoice id", () => {
    const uri = buildSep7Uri(sample());
    expect(uri.startsWith("web+stellar:pay?")).toBe(true);
    const params = new URLSearchParams(uri.split("?")[1]);
    expect(params.get("destination")).toBe(DEST);
    expect(params.get("amount")).toBe("25.5");
    expect(params.get("memo")).toBe("INV-2026-001");
    expect(params.get("memo_type")).toBe("text");
    expect(params.get("asset_code")).toBeNull();
  });
  it("includes asset fields for issued assets", () => {
    const uri = buildSep7Uri(sample({ assetCode: "USDC", assetIssuer: ISSUER }));
    const params = new URLSearchParams(uri.split("?")[1]);
    expect(params.get("asset_code")).toBe("USDC");
    expect(params.get("asset_issuer")).toBe(ISSUER);
  });
  it("throws on invalid invoices", () => {
    expect(() => buildSep7Uri(sample({ amount: "-1" }))).toThrow(/Invalid invoice/);
  });
});

describe("share links", () => {
  it("round-trips an invoice through the URL fragment", () => {
    const inv = sample({ dueDate: "2026-12-31" });
    const link = buildShareLink("https://example.com/app", inv);
    expect(link).toContain("#pay=");
    expect(parseShareLink(link)).toEqual(inv);
  });
  it("rejects links without an invoice payload", () => {
    expect(() => parseShareLink("https://example.com/app")).toThrow(/No invoice/);
  });
});

describe("verifyPayment (mocked Horizon)", () => {
  function mockFetch(payments: unknown[], memo: string | null) {
    return async (url: string) => ({
      ok: true,
      json: async () =>
        url.includes("/payments")
          ? { _embedded: { records: payments } }
          : { memo },
    });
  }

  it("finds a matching payment by memo, asset, and amount", async () => {
    const fetchFn = mockFetch(
      [{
        type: "payment",
        to: DEST,
        amount: "30",
        asset_type: "native",
        transaction_hash: "abc123",
        created_at: "2026-12-20T01:00:00Z",
      }],
      "INV-2026-001",
    );
    const result = await verifyPayment(sample(), { fetchFn });
    expect(result.paid).toBe(true);
    expect(result.payment?.txHash).toBe("abc123");
  });

  it("does not match a payment with the wrong memo", async () => {
    const fetchFn = mockFetch(
      [{ type: "payment", to: DEST, amount: "30", asset_type: "native", transaction_hash: "abc123", created_at: "" }],
      "INV-OTHER",
    );
    expect((await verifyPayment(sample(), { fetchFn })).paid).toBe(false);
  });

  it("does not match underpayment", async () => {
    const fetchFn = mockFetch(
      [{ type: "payment", to: DEST, amount: "10", asset_type: "native", transaction_hash: "abc123", created_at: "" }],
      "INV-2026-001",
    );
    expect((await verifyPayment(sample(), { fetchFn })).paid).toBe(false);
  });

  it("returns unpaid when Horizon errors", async () => {
    const fetchFn = async () => ({ ok: false, json: async () => ({}) });
    expect((await verifyPayment(sample(), { fetchFn })).paid).toBe(false);
  });
});

describe("formatInvoiceSummary", () => {
  it("includes amount, destination, and required memo", () => {
    const text = formatInvoiceSummary(sample());
    expect(text).toContain("25.5 XLM");
    expect(text).toContain(DEST);
    expect(text).toContain("Memo (required): INV-2026-001");
  });
});
