import {
  buildSep7Uri,
  buildShareLink,
  formatInvoiceSummary,
  parseShareLink,
  verifyPayment,
  type Invoice,
} from "./invoice.js";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function newInvoiceId(): string {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return `INV-${ymd}-${Math.floor(Math.random() * 900 + 100)}`;
}

function renderPayView(inv: Invoice): void {
  $("create-view").hidden = true;
  $("pay-view").hidden = false;
  $("pay-summary").textContent = formatInvoiceSummary(inv);
  const sep7 = buildSep7Uri(inv);
  const link = $("wallet-link") as HTMLAnchorElement;
  link.href = sep7;
  $("sep7-text").textContent = sep7;

  $("check-btn").addEventListener("click", async () => {
    const status = $("pay-status");
    status.textContent = "Checking Stellar testnet (Horizon)...";
    try {
      const result = await verifyPayment(inv);
      status.textContent = result.paid
        ? `Paid. Transaction ${result.payment?.txHash} at ${result.payment?.createdAt}.`
        : `Not paid yet (checked ${result.checkedAt}). If you just paid, wait ~10 seconds and check again.`;
    } catch (err) {
      status.textContent = `Check failed: ${err instanceof Error ? err.message : String(err)}`;
    }
  });
}

function initCreateView(): void {
  ($("f-id") as HTMLInputElement).value = newInvoiceId();
  $("create-btn").addEventListener("click", () => {
    const assetCode = ($("f-asset") as HTMLSelectElement).value;
    const inv: Invoice = {
      id: ($("f-id") as HTMLInputElement).value.trim(),
      destination: ($("f-destination") as HTMLInputElement).value.trim(),
      amount: ($("f-amount") as HTMLInputElement).value.trim(),
      assetCode,
      assetIssuer: assetCode === "XLM" ? undefined : ($("f-issuer") as HTMLInputElement).value.trim(),
      description: ($("f-description") as HTMLInputElement).value.trim(),
      dueDate: ($("f-due") as HTMLInputElement).value || undefined,
      createdAt: new Date().toISOString(),
    };
    const out = $("create-output");
    try {
      const share = buildShareLink(window.location.origin + window.location.pathname, inv);
      out.innerHTML = "";
      const p = document.createElement("p");
      p.textContent = "Share this link with your client:";
      const a = document.createElement("a");
      a.href = share;
      a.textContent = share;
      const pre = document.createElement("pre");
      pre.textContent = formatInvoiceSummary(inv);
      out.append(p, a, pre);
    } catch (err) {
      out.textContent = err instanceof Error ? err.message : String(err);
    }
  });
}

if (window.location.hash.includes("#pay=")) {
  try {
    renderPayView(parseShareLink(window.location.href));
  } catch (err) {
    $("pay-view").hidden = false;
    $("pay-summary").textContent = err instanceof Error ? err.message : String(err);
  }
} else {
  initCreateView();
}
