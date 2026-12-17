#!/usr/bin/env node
// One-off: copy the invoice rows from the Google Sheet into Netlify Blobs (store "invoices").
//
//   node scripts/import-sheet.js --dry-run                      read the Sheet, print what would be written
//   NETLIFY_SITE_ID=... NETLIFY_AUTH_TOKEN=... node scripts/import-sheet.js
//
// Reads Google credentials and GOOGLE_SHEET_ID from .env, like the CLI. Safe to run twice: an invoice
// number already in Blobs is skipped, never overwritten. The Sheet is only read.
// The Sheet never stored line items, so imported invoices have items: [] and can't be reprinted.
require("dotenv").config();
const { getAllRows } = require("../lib/sheets");
const { saveInvoice } = require("../lib/invoices");

const SKIP = new Set(["HK1N4RL3"]); // the "TEST - delete me" row from testing the web app

// A Sheet date cell: an ISO string (how the CLI wrote it), a formatted date, or a serial day number.
function toISO(v) {
  if (v === "" || v == null) return "";
  const d = typeof v === "number" ? new Date(Date.UTC(1899, 11, 30) + v * 864e5) : new Date(v);
  return isNaN(d) ? String(v) : d.toISOString();
}

// Sheet columns A:G: number, total, name, email, status, date created, date fulfilled.
function rowToInvoice([invoiceNumber, total, recipientName, recipientEmail, status, dateCreated, dateFulfilled]) {
  const created = toISO(dateCreated);
  const due = created && !isNaN(new Date(created)) ? new Date(new Date(created).getTime() + 30 * 864e5).toISOString() : "";
  return {
    invoiceNumber: String(invoiceNumber).trim(),
    recipientName: String(recipientName ?? "").trim(),
    recipientEmail: String(recipientEmail ?? "").trim(),
    items: [],
    total: Number(String(total).replace(/[^0-9.-]/g, "")) || 0,
    dateCreated: created,
    dateDue: due, // the CLI always set due = created + 30 days
    status: String(status ?? "").trim(),
    dateFulfilled: toISO(dateFulfilled),
    source: "sheet",
  };
}

async function importRows(rows, storeOpts, { dryRun = false, log = console.log } = {}) {
  const counts = { written: 0, existed: 0, skipped: 0 };
  for (const row of rows) {
    const inv = rowToInvoice(row);
    if (!/^[A-Z0-9]{1,20}$/.test(inv.invoiceNumber) || SKIP.has(inv.invoiceNumber)) {
      counts.skipped++;
      log(`skip  ${inv.invoiceNumber || "(blank row)"}`);
      continue;
    }
    if (dryRun) {
      counts.written++;
      log(`would write ${inv.invoiceNumber}  ${inv.recipientName}  £${inv.total.toFixed(2)}  ${inv.dateCreated.slice(0, 10)}`);
      continue;
    }
    const isNew = await saveInvoice(inv, storeOpts);
    counts[isNew ? "written" : "existed"]++;
    log(`${isNew ? "wrote" : "had  "} ${inv.invoiceNumber}`);
  }
  return counts;
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const siteID = process.env.NETLIFY_SITE_ID;
  const token = process.env.NETLIFY_AUTH_TOKEN;
  if (!dryRun && (!siteID || !token)) {
    console.error("Set NETLIFY_SITE_ID and NETLIFY_AUTH_TOKEN (or pass --dry-run).");
    process.exit(1);
  }
  const rows = await getAllRows();
  const storeOpts = { siteID, token, ...(process.env.BLOBS_API_URL && { apiURL: process.env.BLOBS_API_URL }) };
  const c = await importRows(rows, storeOpts, { dryRun });
  console.log(`${rows.length} rows: ${c.written} ${dryRun ? "to write" : "written"}, ${c.existed} already there, ${c.skipped} skipped`);
}

if (require.main === module) main().catch((err) => (console.error(err.message), process.exit(1)));
module.exports = { rowToInvoice, importRows };
