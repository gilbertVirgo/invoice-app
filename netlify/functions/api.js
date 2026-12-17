// All server endpoints for the web app. Every route except login checks the session cookie.
const auth = require("../../lib/auth");
const renderInvoice = require("../../lib/renderInvoice");
const generatePDF = require("../../lib/generatePDF");
const generateInvoiceNumber = require("../../lib/generateInvoiceNumber");
const getDateDue = require("../../lib/getDateDue");
const invoices = require("../../lib/invoices");
const { connectLambda } = require("@netlify/blobs");
const { cleanActions, SCHEMA } = require("../../public/assistant");
const Anthropic = require("@anthropic-ai/sdk");

const ASSISTANT_SYSTEM = `You are the voice assistant in an invoice app. The person tapped the mic and spoke, or typed; speech-to-text text, so ignore filler and read obvious mishearings as what they sound like ("at" in emails, "dot com"). You get what's on their screen as JSON. Reply with the actions that do what they asked, in the order said. Never ask a question back: make the most sensible guess; they can Undo and fix anything by touch.

Actions:
- set_client {name, email?}: who the invoice is for. If the name matches one in context.clients (also a nickname, first name or mishearing), use that client's exact name and email. Otherwise use the name as said and an email only if they said one.
- add_item {billing, description, quantity, price?}: a new item. billing "hours" when they talk about time (hours, an afternoon = 4 hours, a day = 8 hours), else "units". price is the hourly rate or unit price in pounds; leave it out for hours if not said (the app uses £40). description: a short Sentence case description of the work or thing, not their whole sentence.
- update_item {item?, billing?, description?, quantity?, price?}: change an existing item. item is the 1-based number; leave it out to mean the item they last added or touched (context.last_item). Only include the fields that change. Short follow-ups are changes to that item: "make that 3 hours" → update_item {quantity: 3}; "at 50" → {price: 50}; "call it design" → {description: "Design"}. When they name an item by what it is ("the dev work", "the widgets"), use that item's number: "45 an hour for the dev work" → update_item {item: <its number>, price: 45}.
- remove_item {item?}: take an item off.
- preview: show the invoice without creating it.
- create_invoice: they want to create, send, finish or save the invoice. The app asks them to confirm; you never create it yourself.
- save_pdf: they want the PDF.
- log_out: they want to log out.
- show_invoices: they want to see their invoices, past invoices or what they've billed.
- open_invoice {number}: one invoice in context.invoices (newest first), to see or reprint it. Pick it by number, client or date: "Henry's last invoice" → the first one for Henry. Follow with save_pdf if they want the PDF.
- new_invoice: back to writing a new invoice (from the invoices list). Editing actions do this by themselves; don't add it to them.
- answer {text}: a question about what's on screen (total, items, clients in context.clients) or past invoices (context.invoices). One or two short sentences, UK money format (£1,234.50). If the context doesn't hold it, say so briefly.

People ramble: pick out every item, ignore asides, the last word wins on anything they correct ("no wait, 3 hours"). "2 and a half" = 2.5. Return actions: [] if nothing they said fits.`;

async function assistant(text, context) {
  const client = new Anthropic({ timeout: 9000, maxRetries: 0 }); // Netlify Functions stop at 10 s
  const msg = await client.messages.create({
    model: "claude-haiku-5-5",
    max_tokens: 4000,
    system: ASSISTANT_SYSTEM,
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
    messages: [{ role: "user", content: `On screen:\n${JSON.stringify(context)}\n\nThey said:\n${text}` }],
  });
  if (msg.stop_reason === "refusal") throw new Error("refused");
  const block = msg.content.find((b) => b.type === "text");
  return cleanActions(JSON.parse(block ? block.text : "{}").actions);
}

const json = (statusCode, body, headers = {}) => ({
  statusCode,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
  body: body === undefined ? "" : JSON.stringify(body),
});

const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Same rules as the CLI prompts. Returns the cleaned invoice data or throws a message.
function parseInvoice(body) {
  const name = String(body?.recipientName ?? "").trim();
  const email = String(body?.recipientEmail ?? "").trim();
  if (!name) throw "Add the client's name";
  if (!emailRegex.test(email)) throw "Check the client's email";
  if (!Array.isArray(body.items) || body.items.length === 0) throw "Add at least one item";
  const items = body.items.map((it, i) => {
    const item = {
      billingType: it.billingType === "hours" ? "hours" : "units",
      description: String(it.description ?? "").trim(),
      quantity: parseFloat(it.quantity),
      unitPrice: parseFloat(it.unitPrice),
    };
    if (!item.description) throw `Item ${i + 1} needs a description`;
    if (!(item.quantity > 0)) throw `Item ${i + 1}: hours or quantity must be more than 0`;
    if (!(item.unitPrice >= 0) || !isFinite(item.unitPrice)) throw `Item ${i + 1}: rate or price can't be below 0`;
    return item;
  });
  return { recipientName: name, recipientEmail: email, items };
}

// Browser print settings matching the CLI's puppeteer.pdf() call, plus a title
// so "Save as PDF" suggests invoice-<NUMBER>.pdf.
const forPrint = (html, number) =>
  html.replace(
    "</head>",
    `<title>invoice-${number}</title><style>@page { size: A4; margin: 12mm 12mm 14mm 12mm; }</style></head>`,
  );

exports.handler = async (event) => {
  if (event.blobs) connectLambda(event); // this site's store credentials; absent outside Netlify, and login needs no store
  // Reached through the /api/* redirect in netlify.toml.
  const route = event.path.replace(/^\/(api|\.netlify\/functions\/api)\//, "");
  const method = event.httpMethod;
  const body = (() => {
    try {
      return JSON.parse(event.body || "null");
    } catch {
      return null;
    }
  })();

  if (route === "login" && method === "POST") {
    const password = body?.password;
    if (!auth.checkPassword(password || "")) {
      await new Promise((r) => setTimeout(r, 1000)); // slow down guessing
      return json(401, { error: "Wrong password" });
    }
    const secure = !/^(localhost|127\.0\.0\.1)(:|$)/.test(event.headers.host || "");
    return json(204, undefined, { "Set-Cookie": auth.sessionCookie(secure) });
  }

  if (route === "logout" && method === "POST") {
    return json(204, undefined, { "Set-Cookie": auth.clearCookie });
  }

  if (!auth.isAuthed(event.headers.cookie)) return json(401, { error: "Not logged in" });

  // Invoice store reads: a store failure is one clear message, not a stack trace.
  const read = async (fn) => {
    try {
      return await fn();
    } catch (err) {
      console.error("read invoices", err);
      throw json(502, { error: "Couldn't read your invoices. Try again in a moment." });
    }
  };

  if (route === "recipients" && method === "GET") {
    return read(async () => json(200, await invoices.listClients())).catch((r) => r);
  }

  if (route === "invoices" && method === "GET") {
    let all;
    try {
      all = await read(() => invoices.listInvoices());
    } catch (r) {
      return r;
    }
    return json(
      200,
      all.map((inv) => ({
        invoiceNumber: inv.invoiceNumber,
        recipientName: inv.recipientName,
        recipientEmail: inv.recipientEmail,
        dateCreated: inv.dateCreated,
        total: inv.total,
        status: inv.status,
        printable: inv.items.length > 0,
      })),
    );
  }

  // One past invoice, re-rendered from what was stored, to reprint or save as PDF.
  const one = route.match(/^invoices\/([A-Z0-9]{1,20})$/);
  if (one && method === "GET") {
    let inv;
    try {
      inv = await read(() => invoices.getInvoice(one[1]));
    } catch (r) {
      return r;
    }
    if (!inv) return json(404, { error: `No invoice ${one[1]}` });
    const html = inv.items.length
      ? forPrint(await renderInvoice({ ...inv, dateDue: new Date(inv.dateDue) }), inv.invoiceNumber)
      : null; // imported from the Sheet, which never kept the items
    return json(200, { invoice: inv, html });
  }

  if (route === "invoice" && method === "POST") {
    let invoiceData;
    try {
      invoiceData = parseInvoice(body);
    } catch (msg) {
      return json(400, { error: String(msg) });
    }
    const save = body.save === true;
    let record = null;
    invoiceData.invoiceNumber = "PREVIEW";
    invoiceData.dateDue = getDateDue();

    if (save) {
      record = {
        ...invoiceData,
        total: invoices.total(invoiceData.items),
        dateCreated: new Date().toISOString(),
        dateDue: invoiceData.dateDue.toISOString(),
        status: "Awaiting payment",
        source: "web",
      };
      try {
        // A new random number each try; saveInvoice never overwrites an existing one.
        let saved = false;
        for (let i = 0; i < 3 && !saved; i++) saved = await invoices.saveInvoice({ ...record, invoiceNumber: (record.invoiceNumber = generateInvoiceNumber()) });
        if (!saved) throw new Error("no free invoice number");
      } catch (err) {
        console.error("save invoice", err);
        return json(502, { error: `Invoice not created: couldn't save it (${err.message}). Nothing was saved; try again.` });
      }
      invoiceData.invoiceNumber = record.invoiceNumber;
    }
    const html = forPrint(await renderInvoice(invoiceData), invoiceData.invoiceNumber);
    return json(200, { invoiceNumber: invoiceData.invoiceNumber, html, invoice: record });
  }

  // A created invoice as a PDF file. The page sends the invoice it shows, since the
  // store's reads can lag a just-created one by up to a minute.
  if (route === "pdf" && method === "POST") {
    let invoiceData;
    try {
      invoiceData = parseInvoice(body);
    } catch (msg) {
      return json(400, { error: String(msg) });
    }
    const number = String(body.invoiceNumber ?? "");
    const dateDue = new Date(body.dateDue);
    if (!/^[A-Z0-9]{1,20}$/.test(number) || isNaN(dateDue)) return json(400, { error: "Not a created invoice" });
    try {
      const pdf = await generatePDF({ ...invoiceData, invoiceNumber: number, dateDue });
      return {
        statusCode: 200,
        headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="invoice-${number}.pdf"`, "Cache-Control": "no-store" },
        body: pdf.toString("base64"),
        isBase64Encoded: true,
      };
    } catch (err) {
      console.error("pdf", err);
      return json(502, { error: "Couldn't make the PDF. Try again." });
    }
  }

  if (route === "assistant" && method === "POST") {
    const text = body?.text;
    if (typeof text !== "string" || !text.trim() || text.length > 4000) return json(400, { error: "Nothing to do" });
    const context = body.context ?? {};
    if (JSON.stringify(context).length > 40000) return json(400, { error: "Too much on screen" });
    try {
      return json(200, { actions: await assistant(text, context) });
    } catch (err) {
      console.error("assistant", err);
      const status = err.status || (err.name === "APIConnectionTimeoutError" ? 504 : 502);
      return json(502, { error: `Assistant isn't answering (error ${status})` });
    }
  }

  return json(404, { error: "Not found" });
};
