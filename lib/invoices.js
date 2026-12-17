// Invoices in Netlify Blobs: one store "invoices", one key per invoice number, a JSON value.
//   { invoiceNumber, recipientName, recipientEmail, items, total, dateCreated, dateDue, status, source }
// Imported Sheet rows have no items (the Sheet never stored them): items is [] and source is "sheet".
// `opts` is passed to getStore: empty inside a Netlify Function, { siteID, token } (or a test server's URLs) elsewhere.
const { getStore } = require("@netlify/blobs");

// Default (eventual) reads: a new invoice can take up to a minute to show in reads elsewhere. Strong reads need an
// uncachedEdgeURL that connectLambda (v1 functions) never sets, so they'd fail. The page that created an invoice
// keeps its own copy until the list catches up.
const store = (opts = {}) => getStore({ name: "invoices", ...opts });

const total = (items) => items.reduce((sum, it) => sum + it.quantity * it.unitPrice, 0);

// Save a new invoice. Never overwrites: returns false if that number is already taken.
async function saveInvoice(invoice, opts) {
  const { modified } = await store(opts).setJSON(invoice.invoiceNumber, invoice, { onlyIfNew: true });
  return modified;
}

const getInvoice = (number, opts) => store(opts).get(number, { type: "json" });

// Every invoice, newest first.
// ponytail: one read per invoice; fine for hundreds. Keep a summary index blob if the list gets slow.
async function listInvoices(opts) {
  const s = store(opts);
  const { blobs } = await s.list();
  const all = await Promise.all(blobs.map((b) => s.get(b.key, { type: "json" })));
  return all.filter(Boolean).sort((a, b) => String(b.dateCreated).localeCompare(String(a.dateCreated)));
}

// The distinct clients across all invoices, most recently invoiced first (keyed by email, like the Sheet version).
async function listClients(opts) {
  const seen = new Map();
  for (const inv of await listInvoices(opts)) {
    const email = (inv.recipientEmail || "").trim();
    const name = (inv.recipientName || "").trim();
    if (name && email && !seen.has(email.toLowerCase())) seen.set(email.toLowerCase(), { name, email });
  }
  return [...seen.values()];
}

module.exports = { saveInvoice, getInvoice, listInvoices, listClients, total };
