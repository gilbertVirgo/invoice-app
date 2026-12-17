# Invoice app

Write an invoice by voice or touch in any browser, create it, and save it as a PDF. Invoices are kept in Netlify Blobs (store `invoices`, one JSON entry per invoice number), not the Google Sheet. Files: `public/index.html` (the page), `netlify/functions/api.js` (login, clients, invoices), `lib/invoices.js` (the store), `lib/auth.js` (password + signed cookie).

- **Login:** one password (`APP_PASSWORD`). A correct password sets a signed, HttpOnly session cookie for 30 days. Every API route except login returns 401 without it, so the page shows nothing but the login box until you sign in. Changing `SESSION_SECRET` logs out every device.
- **Voice first:** tap the Speak key (or hold it, or hold Option+Space) and say what you want: "for Henry, two and a half hours of dev work", "make that 3 hours", "create the invoice". Changes happen at once with Undo; creating always asks you to confirm. The typing field above the key does the same. Needs `ANTHROPIC_API_KEY`. Look and words: `DESIGN.md` (house style in `~/design-system`).
- **Invoices:** every created invoice, newest first (number, client, date, total). Open one to see it again or Save PDF. Invoices copied from the Sheet show their total and status but can't be printed: the Sheet never kept their items. The "Saved" client list comes from these invoices.
- **PDF:** "Create invoice" (after the confirm) keeps the invoice in Invoices and shows it; "Save PDF" opens the browser's print dialog (choose "Save as PDF", turn off "Headers and footers"). "Preview" renders without saving, so you can check and fix the form first.

Run locally (reads `.env`; add `APP_PASSWORD` and `SESSION_SECRET` to it first):

```bash
netlify dev
```

Deploy:

1. Link the repo to a new Netlify site, either in the Netlify UI (Add new site → Import from Git; no build command, publish directory `public`) or from this folder:

   ```bash
   netlify init
   ```

2. Set the env vars. The web app doesn't use the Google ones, so leave them out (this sends every other value in `.env`):

   ```bash
   netlify env:import <(grep -v '^GOOGLE_' .env)
   ```

   ```bash
   netlify env:set APP_PASSWORD "a long password"
   ```

   ```bash
   netlify env:set SESSION_SECRET "$(openssl rand -hex 32)"
   ```

   ```bash
   netlify env:set ANTHROPIC_API_KEY "<your key>"
   ```

   Required: `APP_PASSWORD`, `SESSION_SECRET`, `ANTHROPIC_API_KEY` and the `COMPANY_*` vars. Netlify Blobs needs no setup or env vars. Netlify Functions allow about 4 KB of env vars in total.

3. Deploy (Git-connected sites deploy on every push instead):

   ```bash
   netlify deploy --prod
   ```

4. Once, copy the Sheet's invoices into the site's store. It reads the Sheet with the Google credentials in `.env`, never changes the Sheet, skips the "TEST - delete me" row (HK1N4RL3), and skips any invoice number already in the store, so running it twice is safe. Check what it would write first:

   ```bash
   node scripts/import-sheet.js --dry-run
   ```

   Then run it with the site's ID (`netlify status` shows it as Project Id) and a personal access token (Netlify: User settings → Applications → New access token):

   ```bash
   NETLIFY_SITE_ID=<project id> NETLIFY_AUTH_TOKEN=<token> node scripts/import-sheet.js
   ```

Tests: `npm test` (login cookie, action checks, and the invoice store and Sheet import against a local Blobs server) and `node e2e/journeys.mjs` (the voice and touch journeys in a headless browser, with fake speech and a stand-in for the model).

Wrong passwords are slowed by 1 second but not otherwise rate-limited, so use a long password.

---

## Google Sheet (import only)

Invoices used to be kept in a Google Sheet (Sheet1, columns: number, total, client name, client email, status, date
created, date fulfilled). The web app doesn't use it; only `scripts/import-sheet.js` reads it, once, with a Google
service account that can view the sheet. Put these in `.env`:

- `GOOGLE_SHEET_ID`: the spreadsheet ID
- `GOOGLE_SERVICE_ACCOUNT_JSON` (the key as one JSON string) or `GOOGLE_SERVICE_ACCOUNT_FILE` (a path to the key file)

If it reports "Google Sheets API has not been used in project...", enable the Sheets API for the service account's
project in the Google Cloud Console and wait a few minutes.

---

## Structure

- `public/index.html`: the page (login, Client, Items, Review, Invoices, the speak dock)
- `public/assistant.js`: the voice actions and their checks, shared by the page and the server
- `netlify/functions/api.js`: login, clients, invoices, the assistant
- `lib/invoices.js`: the invoice store (Netlify Blobs)
- `lib/renderInvoice.js` and `templates/invoice.ejs`: the printed invoice
- `lib/auth.js`: password and signed cookie
- `lib/sheets.js` and `scripts/import-sheet.js`: the one-off Sheet import
- `lib/config.js`: company details from env vars

Env vars: `APP_PASSWORD`, `SESSION_SECRET`, `ANTHROPIC_API_KEY`, `COMPANY_NAME`, `COMPANY_ADDRESS`, `COMPANY_CITY`,
`COMPANY_POSTCODE`, `COMPANY_COUNTRY`, `COMPANY_PHONE`, `COMPANY_BANK_NAME`, `COMPANY_BANK_SORTCODE`,
`COMPANY_BANK_ACCOUNT_NUMBER`, `COMPANY_BANK_IBAN`. Start from `.env.example`. Needs Node.js 18 or later.

---

## Removing sensitive data from git history (optional)

If you've previously committed COMPANY details (or other secrets) to the repository, moving them into `.env` does not remove them from your git history. To fully remove secrets before pushing to a public repository use a history-rewrite tool such as `git filter-repo` (recommended) or the BFG Repo Cleaner.

Example using `git filter-repo` (install from https://github.com/newren/git-filter-repo):

```bash
# remove a file from history entirely (this rewrites history)
# WARNING: backup first and coordinate with collaborators
git filter-repo --invert-paths --path lib/config.js
```

Example using BFG (easier for simple cases):

```bash
# replace all occurrences of a secret string
# create replacements.txt containing the patterns to replace
bfg --replace-text replacements.txt
# then force-push the cleaned history to your remote
git push --force
```

Caution: rewriting history changes commit SHAs and requires force-pushing; coordinate with collaborators and back up your repository before proceeding.

---
