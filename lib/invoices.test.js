// The Blobs invoice store and the Sheet import, against a local Netlify Blobs server (no Netlify account).
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const invoices = require("./invoices");
const { importRows, rowToInvoice } = require("../scripts/import-sheet");

test("save, list, reopen, clients, and the Sheet import", async () => {
  const { BlobsServer } = await import("@netlify/blobs/server");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "blobs-"));
  const server = new BlobsServer({ directory, token: "t" });
  const { port } = await server.start();
  const opts = { siteID: "local", token: "t", apiURL: `http://localhost:${port}` };
  try {
    const inv = {
      invoiceNumber: "WEB00001",
      recipientName: "Henry Silk",
      recipientEmail: "henry@example.com",
      items: [{ description: "Dev work", quantity: 2.5, unitPrice: 40 }],
      total: 100,
      dateCreated: "2026-12-01T10:00:00.000Z",
      dateDue: "2026-12-31T10:00:00.000Z",
      status: "Awaiting payment",
      source: "web",
    };
    assert.equal(await invoices.saveInvoice(inv, opts), true);
    assert.equal(await invoices.saveInvoice({ ...inv, total: 1 }, opts), false, "overwrote an existing number");
    assert.equal((await invoices.getInvoice("WEB00001", opts)).total, 100);

    const rows = [
      ["OLD00001", 250, "Henry Silk", "HENRY@example.com", "Paid", "2025-03-01T09:00:00.000Z", "2025-03-20T09:00:00.000Z"],
      ["OLD00002", "1,200.50", "Acme Ltd", "ap@acme.test", "Awaiting payment", 45900], // serial date, formatted total
      ["HK1N4RL3", 80, "TEST - delete me", "test@example.com", "Awaiting payment", "2026-12-10T00:00:00.000Z"],
      [],
    ];
    const log = () => {};
    assert.deepEqual(await importRows(rows, opts, { log }), { written: 2, existed: 0, skipped: 2 });
    assert.deepEqual(await importRows(rows, opts, { log }), { written: 0, existed: 2, skipped: 2 }, "second run changed things");

    const list = await invoices.listInvoices(opts);
    assert.deepEqual(list.map((i) => i.invoiceNumber), ["WEB00001", "OLD00002", "OLD00001"], "newest first");
    const old = list.find((i) => i.invoiceNumber === "OLD00002");
    assert.equal(old.total, 1200.5);
    assert.equal(old.dateCreated.slice(0, 10), "2025-08-31");
    assert.deepEqual(old.items, []);
    assert.equal(rowToInvoice(rows[0]).dateDue.slice(0, 10), "2025-03-31");

    // Distinct clients, newest first, the same email in any case counted once.
    assert.deepEqual(await invoices.listClients(opts), [
      { name: "Henry Silk", email: "henry@example.com" },
      { name: "Acme Ltd", email: "ap@acme.test" },
    ]);
  } finally {
    await server.stop();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
