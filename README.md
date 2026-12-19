# Stellar Invoice Link

Shareable payment links for freelancers on Stellar. Create an invoice, send one link, get paid in XLM or an issued asset (e.g. USDC), and verify the payment on-chain by invoice memo — no server, no account, no custody.

Built for **Stellar Hacks: Full Orbit** (DoraHacks). The invoice itself lives in the URL fragment, so the app can be hosted as static files anywhere and never sees or holds funds.

## How it works

1. **Create** — The freelancer enters their Stellar account (`G...`), amount, asset, description, and an invoice ID. The app validates everything locally (account shape, positive amount with ≤7 decimals, issuer required for non-XLM assets, invoice ID ≤28 chars because it becomes the Stellar text memo).
2. **Share** — The app produces a link like `https://your-host/#pay=<base64url-invoice>`. The invoice JSON travels in the fragment, which browsers never send to a server.
3. **Pay** — The client opens the link and taps "Open in Stellar wallet", which launches a [SEP-0007](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0007.md) `web+stellar:pay` URI with destination, amount, asset, and the invoice ID as the text memo pre-filled.
4. **Verify** — "Check payment status" queries Horizon for payments to the destination and matches on memo = invoice ID, asset (and issuer), and amount ≥ invoice amount. A match returns the transaction hash and timestamp.

## Run it

```bash
npm install
npm run build
# serve the repo root statically, then open /public/
npx serve .        # or any static server
```

Open `public/index.html`, create an invoice, and open the generated link in a second tab to see the pay view.

### CLI demo (no browser)

```bash
npm run demo                                  # sample invoice: summary, SEP-0007 URI, share link
npm run demo -- --verify G<testnet-account>   # also query testnet Horizon for payment
```

## Testnet walkthrough (for judges)

1. Create a testnet account with any Stellar wallet/lab and fund it via Friendbot.
2. In the app, create an invoice with that account as destination (or run `npm run demo -- --verify <account>`).
3. Pay the invoice from a second testnet account, using the SEP-0007 URI or by sending manually with the invoice ID as the text memo.
4. Click "Check payment status" — it returns `Paid` with the transaction hash once Horizon indexes the payment (~5-10 seconds).

Contract IDs / transaction hashes from the live testnet run are recorded in the DoraHacks submission (testnet account creation is an operator step; the code paths above are covered by unit tests with a mocked Horizon).

## Code map

| File | Purpose |
|---|---|
| `src/invoice.ts` | Pure core: validation, SEP-0007 URI building, share-link encode/decode, Horizon payment verification (injectable fetch) |
| `src/app.ts` | Browser UI wiring for create/pay views |
| `public/index.html` | Static page (create form + pay view) |
| `examples/demo.ts` | CLI demo / judge script |
| `test/invoice.test.ts` | Vitest suite: validation, URI, link round-trip, mocked-Horizon verification (match, wrong memo, underpayment, Horizon error) |

## Tests

```bash
npm test
npm run typecheck
```

## Design notes

- **Memo as the join key.** Stellar text memos cap at 28 bytes, so invoice IDs are validated to ≤28 chars and used as the payment memo. That makes verification a simple, robust match without a database.
- **Amount ≥ invoice amount.** Overpayment still counts as paid; underpayment does not.
- **No keys, ever.** The app never asks for a secret key. Payment happens in the client's own wallet via SEP-0007; verification is read-only Horizon queries.
- **Network default is testnet** (`horizon-testnet.stellar.org`); pass `horizonUrl` to `verifyPayment` for mainnet.

## License

MIT. See [LICENSE](./LICENSE).
