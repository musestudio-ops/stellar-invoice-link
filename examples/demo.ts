/**
 * Demo: create an invoice, print its SEP-0007 URI + share link, and
 * (optionally) verify payment against testnet Horizon.
 *
 * Usage:
 *   npm run demo                      # sample invoice, no network check
 *   npm run demo -- --verify G...     # verify payments to a real testnet account
 */
import {
  buildSep7Uri,
  buildShareLink,
  formatInvoiceSummary,
  verifyPayment,
  type Invoice,
} from "../src/invoice.js";

const verifyAccount = process.argv.includes("--verify")
  ? process.argv[process.argv.indexOf("--verify") + 1]
  : null;

const invoice: Invoice = {
  id: "INV-2026-001",
  destination: verifyAccount ?? "G" + "A".repeat(55),
  amount: "25.5",
  assetCode: "XLM",
  description: "Landing page design (demo)",
  dueDate: "2026-12-31",
  createdAt: new Date().toISOString(),
};

console.log(formatInvoiceSummary(invoice));
console.log("\nSEP-0007 wallet URI:\n" + buildSep7Uri(invoice));
console.log("\nShareable link:\n" + buildShareLink("https://example.com/stellar-invoice-link", invoice));

if (verifyAccount) {
  const result = await verifyPayment(invoice);
  console.log("\nPayment check (testnet):", JSON.stringify(result, null, 2));
} else {
  console.log("\n(No network check: pass --verify <testnet G-account> to query Horizon.)");
}
