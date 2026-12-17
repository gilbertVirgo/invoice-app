// Journeys for the web app: fake speech in, the screen shows the change, Undo puts it back.
//   node e2e/journeys.mjs        (screenshots land in e2e/shots/)
// Serves public/ itself and answers /api/* with a fake: a few fixed phrases stand in for the model, and nothing
// touches Netlify Blobs. This proves what the app does with a good answer, not that the model gives one.
import { createServer } from "node:http";
import { readFileSync, mkdirSync, existsSync } from "node:fs";
import { extname, join } from "node:path";
import { createRequire } from "node:module";

const puppeteer = createRequire(import.meta.url)("puppeteer");
const ROOT = new URL("../public/", import.meta.url).pathname;
const OUT = new URL("shots/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

// ---- Static files ----
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".ttf": "font/ttf" };
const server = createServer((req, res) => {
  const path = join(ROOT, new URL(req.url, "http://x").pathname.replace(/\/$/, "/index.html"));
  if (!path.startsWith(ROOT) || !existsSync(path)) return res.writeHead(404).end();
  res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }).end(readFileSync(path));
}).listen(0);
const BASE = `http://localhost:${server.address().port}`;

// ---- Fake API ----
const MODEL = [
  [/fail/, null],
  [/show my invoices/i, [{ type: "show_invoices" }]],
  [/acme.*last invoice/i, [{ type: "open_invoice", number: "OLD00002" }]],
  [/henry.*last invoice.*pdf/i, [{ type: "open_invoice", number: "TEST1234" }, { type: "save_pdf" }]],
  [/henry.*dev/i, [{ type: "set_client", name: "Henry Silk" }, { type: "add_item", billing: "hours", description: "Dev work", quantity: 2.5 }]],
  [/acme/i, [{ type: "set_client", name: "Acme Ltd", email: "hello@acme.com" }, { type: "update_item", item: 1, billing: "hours", description: "Design", quantity: 4, price: 50 }]],
  [/make that 3 hours/i, [{ type: "update_item", quantity: 3 }]],
  [/widgets/i, [{ type: "add_item", billing: "units", description: "Widgets", quantity: 3, price: 15 }]],
  [/total/i, [{ type: "answer", text: "The total is £100.00." }]],
  [/create/i, [{ type: "create_invoice" }]],
];
function fakeApi(state, method, route, body) {
  state.calls.push(`${method} ${route}${route === "invoice" ? (body.save ? " save" : " preview") : ""}`);
  if (route === "login") return body.password === "pw" ? ((state.authed = true), [204, null]) : [401, { error: "Wrong password" }];
  if (!state.authed) return [401, { error: "Not logged in" }];
  if (route === "recipients") return [200, [{ name: "Henry Silk", email: "henry@example.com" }]];
  // Invoices: two imported from the Sheet (no items, so no html), plus any created here.
  if (route === "invoices") return [200, state.invoices.map(({ html, ...i }) => ({ ...i, printable: !!html }))];
  const one = route.match(/^invoices\/(\w+)$/);
  if (one) {
    const inv = state.invoices.find((i) => i.invoiceNumber === one[1]);
    return inv ? [200, { invoice: { ...inv, html: undefined }, html: inv.html }] : [404, { error: `No invoice ${one[1]}` }];
  }
  if (route === "assistant") {
    const hit = MODEL.find(([re]) => re.test(body.text));
    if (hit && !hit[1]) return [502, { error: "Assistant isn't answering (error 502)" }];
    return [200, { actions: hit ? hit[1] : [] }];
  }
  if (route === "invoice") {
    const number = body.save ? "TEST1234" : "PREVIEW";
    const html = `<html><head><title>invoice-${number}</title></head><body>Invoice ${number}</body></html>`;
    if (body.save) {
      const total = body.items.reduce((t, i) => t + i.quantity * i.unitPrice, 0);
      state.invoices.unshift({ invoiceNumber: number, recipientName: body.recipientName, recipientEmail: body.recipientEmail, total, dateCreated: "2026-12-17T10:00:00.000Z", dateDue: "2027-01-16T10:00:00.000Z", status: "Awaiting payment", html });
    }
    return [200, { invoiceNumber: number, html, invoice: body.save ? { ...state.invoices[0], html: undefined, items: body.items } : null }];
  }
  if (route === "logout") return (state.authed = false), [204, null];
  return [404, { error: "Not found" }];
}

// ---- Fake speech: __say(text) delivers words; __listening() says whether a recogniser is open ----
function fakeSpeech() {
  let live = null;
  class Rec {
    constructor() { this.parts = []; }
    start() { live = this; }
    stop() { if (live === this) live = null; setTimeout(() => this.onend?.(), 30); }
    abort() { this.stop(); }
  }
  window.SpeechRecognition = Rec;
  window.__say = (t) => { if (!live) return false; live.parts.push(t); live.onresult?.({ results: live.parts.map((p) => [{ transcript: p }]) }); return true; };
  window.__listening = () => !!live;
}

const browser = await puppeteer.launch({ headless: "new" });
const expect = (ok, what) => { if (!ok) throw new Error(what); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(size = { width: 390, height: 844 }, { authed = true } = {}) {
  const page = await browser.newPage();
  await page.setViewport(size);
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
  await page.evaluateOnNewDocument(fakeSpeech);
  const state = {
    authed,
    calls: [],
    invoices: [
      { invoiceNumber: "OLD00002", recipientName: "Acme Ltd", recipientEmail: "ap@acme.test", total: 1200.5, dateCreated: "2025-08-31T00:00:00.000Z", dateDue: "2025-09-30T00:00:00.000Z", status: "Paid" },
      { invoiceNumber: "OLD00001", recipientName: "Henry Silk", recipientEmail: "henry@example.com", total: 250, dateCreated: "2025-03-01T09:00:00.000Z", dateDue: "2025-03-31T09:00:00.000Z", status: "Paid" },
    ],
  };
  await page.setRequestInterception(true);
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (!url.pathname.startsWith("/api/")) return req.continue();
    const [status, json] = fakeApi(state, req.method(), url.pathname.slice(5), JSON.parse(req.postData() || "{}"));
    req.respond({ status, contentType: "application/json", body: json === null ? "" : JSON.stringify(json) });
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  if (process.env.DEBUG) page.on("console", (m) => console.log("  page:", m.text())), page.on("pageerror", (e) => console.log("  pageerror:", e.message));
  await page.goto(BASE + "/");
  if (authed) await page.waitForSelector("#app:not([hidden])");
  return { page, state, errors };
}

const text = (page, sel) => page.$eval(sel, (e) => e.textContent.trim());
const visible = (page, sel) => page.$eval(sel, (e) => !e.hidden && !!e.offsetParent);
/** Tap a control the way a person would: scroll it clear of the dock first. */
async function tap(page, sel) {
  await page.$eval(sel, (e) => e.scrollIntoView({ block: "center" }));
  await page.click(sel);
}
async function tapSpeak(page) {
  const b = await (await page.$("#speak")).boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}
async function say(page, words) {
  await tapSpeak(page);
  await page.waitForFunction(() => window.__listening(), { timeout: 3000 }).catch(async () => {
    const b = await (await page.$("#speak")).boundingBox();
    const st = await page.evaluate((x, y) => ({ at: document.elementFromPoint(x, y)?.outerHTML.slice(0, 80), live: !document.getElementById("live").hidden, failed: document.getElementById("failedText").textContent }), b.x + b.width / 2, b.y + b.height / 2);
    throw new Error(`"${words}" didn't start listening: ${JSON.stringify(st)}`);
  });
  await page.evaluate((w) => __say(w), words);
  await tapSpeak(page); // tap again = done
  await page.waitForFunction(() => document.getElementById("live").hidden && document.getElementById("busy").hidden, { timeout: 5000 }).catch(async (e) => {
    const st = await page.evaluate(() => ({ listening: __listening(), busy: !document.getElementById("busy").hidden, live: !document.getElementById("live").hidden, label: document.getElementById("speak").textContent.trim() }));
    throw new Error(`say "${words}" didn't finish: ${JSON.stringify(st)}`);
  });
}

const journeys = {
  /** The password gate: nothing loads without it; a wrong one says so; the right one opens the app. */
  async login() {
    const { page, state } = await open(undefined, { authed: false });
    await page.waitForSelector("#login:not([hidden])");
    expect(await page.$eval("#app", (e) => e.hidden) && await page.$eval("#dock", (e) => e.hidden), "app or Speak key shown before login");
    await page.type("#password", "nope");
    await page.click("#login button");
    await page.waitForFunction(() => document.getElementById("loginError").textContent === "Wrong password");
    await page.screenshot({ path: OUT + "login.png" });
    await page.$eval("#password", (e) => (e.value = ""));
    await page.type("#password", "pw");
    await page.click("#login button");
    await page.waitForSelector("#app:not([hidden])");
    expect(state.calls.filter((c) => c === "GET recipients").length === 2, "recipients asked for before and after login");
  },

  /** Tap, talk, done → client and item filled → one message → Undo takes it all back. */
  async voice() {
    const { page } = await open();
    await page.screenshot({ path: OUT + "voice-0-empty.png" });
    await tapSpeak(page);
    await page.waitForFunction(() => window.__listening());
    await page.waitForFunction(() => getComputedStyle(document.getElementById("speak")).backgroundColor === "rgb(245, 203, 0)", { timeout: 2000 }).catch(() => { throw new Error("Speak key not yellow while listening"); });
    expect(await text(page, "#heard") === "Listening", "listening not written in words");
    expect(await text(page, "#speak") === "Listening, tap to stop", "Speak button label while listening: " + (await text(page, "#speak")));
    await page.evaluate(() => __say("for henry, two and a half hours of dev work"));
    await page.screenshot({ path: OUT + "voice-1-listening.png" });
    await tapSpeak(page);
    await page.waitForSelector("#toast:not([hidden])");
    const msg = await text(page, "#toastText");
    expect(msg === "Client: Henry Silk. Added item 1: Dev work, 2.5 hours at £40.00", "toast: " + msg);
    expect(await page.$eval("#recipientEmail", (e) => e.value) === "henry@example.com", "existing client's email reused");
    expect(await text(page, "#total") === "£100.00", "total");
    expect(await page.$$eval(".item", (l) => l.length) === 1, "filled the blank item, didn't add a second");
    await page.screenshot({ path: OUT + "voice-2-added.png" });
    await page.click("#undo");
    expect(await text(page, "#total") === "£0.00", "undo reset total");
    expect(await page.$eval("#recipientName", (e) => e.value) === "", "undo cleared client");
    expect(!(await visible(page, "#toast")), "toast gone after Undo");
  },

  /** Vague words apply to the item just added; a second utterance adds a units item. */
  async vague() {
    const { page } = await open();
    await say(page, "henry, 2.5 hours dev work");
    // Spoken on the Client page: the item landed on Items, so the message offers a way there.
    expect(await visible(page, "#toastGo") && (await text(page, "#toastGo")) === "Show items", "no Show items link");
    await page.click("#toastGo");
    await page.waitForSelector("[data-page=items]:not([hidden])");
    await say(page, "make that 3 hours");
    expect(!(await visible(page, "#toastGo")), "Show link offered for the page you're on");
    expect(await text(page, "#toastText") === "Item 1: hours 2.5 → 3", "toast: " + (await text(page, "#toastText")));
    await say(page, "and 3 widgets at 15");
    expect(await text(page, "#total") === "£165.00", "total after widgets: " + (await text(page, "#total")));
    expect(await text(page, "#totalWords") === "Total of 2 items", "state in words");
    const labels = await page.$$eval(".item:nth-child(2) .row > label", (l) => l.map((x) => x.textContent));
    expect(labels.includes("Quantity") && labels.includes("Price (£)"), "units labels: " + labels);
    await page.screenshot({ path: OUT + "vague.png", fullPage: true });
    // Spoken on Items, a client change offers Show client.
    await say(page, "for henry dev work");
    expect((await text(page, "#toastGo")) === "Show client", "no Show client link from Items");
  },

  /** The real model fills the blank first item with update_item: it still reads as an added item. */
  async blankItem() {
    const { page } = await open();
    await say(page, "new client acme, half a day of design at 50");
    expect(await text(page, "#toastText") === "Client: Acme Ltd. Added item 1: Design, 4 hours at £50.00", "toast: " + (await text(page, "#toastText")));
    expect(await text(page, "#total") === "£200.00", "total");
  },

  /** Hold the key, pause longer than a tap allows, let go → one request with all the words. */
  async hold() {
    const { page, state } = await open();
    const b = await (await page.$("#speak")).boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await sleep(500);
    await page.evaluate(() => __say("henry"));
    await sleep(4000);
    expect(await page.evaluate(() => __listening()), "hold stopped on a pause");
    await page.evaluate(() => __say("dev work 2.5 hours"));
    await page.mouse.up();
    await page.waitForSelector("#toast:not([hidden])");
    expect(state.calls.filter((c) => c === "POST assistant").length === 1, "one request for the whole hold");
  },

  /** Option+Space held is the same as holding the key. */
  async shortcut() {
    const { page, state } = await open();
    await page.keyboard.down("Alt");
    await page.keyboard.down("Space");
    await page.waitForFunction(() => window.__listening());
    expect(await text(page, "#speak") === "Listening, let go to stop", "label while holding: " + (await text(page, "#speak")));
    await page.evaluate(() => __say("henry dev work"));
    await page.keyboard.up("Space");
    await page.keyboard.up("Alt");
    await page.waitForSelector("#toast:not([hidden])");
    expect(state.calls.includes("POST assistant"), "shortcut sent the words");
  },

  /** Cancel throws the words away and sends nothing. */
  async cancel() {
    const { page, state } = await open();
    await tapSpeak(page);
    await page.evaluate(() => __say("actually never mind"));
    await page.click("#cancel");
    await sleep(300);
    expect(!state.calls.includes("POST assistant"), "cancel sent something");
    expect(!(await visible(page, "#live")), "listening note still shown");
  },

  /** Create can't be undone: voice opens the same confirm a tap does, filled in; "yes" creates. */
  async create() {
    const { page, state } = await open();
    await say(page, "henry dev work");
    await say(page, "create the invoice");
    expect(await page.$eval("#confirm", (e) => e.open), "voice didn't open the confirm");
    expect(!state.calls.some((c) => c.endsWith(" save")), "created without a yes");
    const filled = await text(page, "#confirmText");
    expect(filled === "Henry Silk, henry@example.com. 1 item, £100.00.", "confirm text: " + filled);
    await page.screenshot({ path: OUT + "create-0-confirm.png" });
    await say(page, "yes");
    await page.waitForFunction(() => !document.getElementById("confirm").open);
    expect(state.calls.filter((c) => c === "POST invoice save").length === 1, "yes didn't create exactly once");
    expect((await text(page, "#status")).startsWith("Invoice TEST1234 created"), "status after create");
    await page.screenshot({ path: OUT + "create-1-created.png" });
    // Tap goes through the same confirm; Cancel sends nothing.
    const before = state.calls.length;
    await sleep(1000); // let the smooth scroll to the invoice finish before tapping
    await page.click("#createBtn");
    expect(await page.$eval("#confirm", (e) => e.open), "tap didn't open the confirm");
    await page.click("#confirmNo");
    expect(state.calls.length === before, "Cancel sent something");
  },

  /** A question gets an answer card; nothing changes. */
  async question() {
    const { page } = await open();
    await say(page, "what's the total");
    expect(await text(page, "#answerText") === "The total is £100.00.", "answer card");
    expect(!(await visible(page, "#toast")), "a question changed something");
    await page.click("#dismiss");
    expect(!(await visible(page, "#answer")), "dismiss");
  },

  /** The assistant fails: the words stay, editable, with the reason in plain words and Retry. Typing works the same way. */
  async failure() {
    const { page } = await open();
    await say(page, "this will fail");
    expect(await visible(page, "#failed"), "no failure note");
    expect(await text(page, "#failedText") === "Assistant isn't answering (error 502)", "failure text: " + (await text(page, "#failedText")));
    expect(await page.$eval("#sayText", (e) => e.value) === "this will fail", "words lost");
    await page.$eval("#sayText", (e) => (e.value = ""));
    await page.type("#sayText", "henry dev work");
    await page.click("#retry");
    await page.waitForSelector("#toast:not([hidden])");
    expect(!(await visible(page, "#failed")), "failure note stayed after a good retry");
    await page.type("#sayText", "3 widgets");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.getElementById("toastText").textContent.startsWith("Added item 2"));
  },

  /** Touch still does everything: add, edit, remove, preview. */
  /** Create an invoice, find it in Invoices, reopen it to reprint; an imported one says why it can't print. */
  async history() {
    const { page, state } = await open();
    await say(page, "henry dev work");
    await say(page, "create the invoice");
    await say(page, "yes");
    await page.waitForFunction(() => /TEST1234 created/.test(document.getElementById("status").textContent));
    // The created message links to it; the header link opens the list.
    await page.click("#switchView");
    await page.waitForFunction(() => document.querySelectorAll("#invoiceList li").length === 3);
    expect((await text(page, "#title")) === "Invoices" && page.url().endsWith("#invoices"), "Invoices page");
    const rows = await page.$$eval("#invoiceList a", (a) => a.map((x) => x.textContent));
    expect(rows[0] === "Henry Silk£100.00TEST1234, 17 Dec 2026", "new invoice first: " + rows[0]);
    expect(rows[1] === "Acme Ltd£1,200.50OLD00002, 31 Aug 2025", "imported row: " + rows[1]);
    await page.screenshot({ path: OUT + "invoices.png" });
    await tap(page, "#invoiceList a[href='#inv-TEST1234']");
    await page.waitForFunction(() => !document.getElementById("pastPreview").hidden);
    expect((await text(page, "#title")) === "Invoice TEST1234" && (await text(page, "#pastTotal")) === "£100.00", "past invoice header");
    expect((await page.$eval("#pastPreview", (f) => f.srcdoc)).includes("Invoice TEST1234"), "reprint shows the stored invoice");
    expect(await visible(page, "#pastPrint"), "no Save PDF on a past invoice");
    await page.screenshot({ path: OUT + "invoice-past.png" });
    // Browser Back returns to the list; an imported one can't print and says why.
    await page.goBack();
    await page.waitForFunction(() => !document.querySelector("[data-page=invoices]").hidden);
    await tap(page, "#invoiceList a[href='#inv-OLD00002']");
    await page.waitForFunction(() => /Google Sheet/.test(document.getElementById("pastNote").textContent));
    expect(!(await visible(page, "#pastPrint")), "Save PDF offered with nothing to print");
    await page.screenshot({ path: OUT + "invoice-imported.png" });
    // Back to writing: the header link returns to the form, draft intact.
    await page.click("#switchView");
    await page.waitForFunction(() => !document.querySelector("[data-page=client]").hidden);
    expect((await page.$eval("#recipientName", (e) => e.value)) === "Henry Silk", "draft lost going to Invoices and back");
    expect(state.calls.filter((c) => c === "POST invoice save").length === 1, "saved more than once");
  },

  /** Voice reaches the list and past invoices from any page, and waits for one to load before printing. */
  async voiceHistory() {
    const { page } = await open();
    await page.evaluate(() => (window.__printed = []));
    await say(page, "show my invoices");
    await page.waitForFunction(() => !document.querySelector("[data-page=invoices]").hidden && document.querySelectorAll("#invoiceList li").length === 2);
    await say(page, "open acme's last invoice");
    await page.waitForFunction(() => document.getElementById("title").textContent === "Invoice OLD00002");
    // Editing by voice from here changes the draft and offers the way back.
    await say(page, "henry dev work");
    expect((await text(page, "#toastGo")).startsWith("Show"), "no Show link from a past invoice");
    // Create, then "Henry's last invoice as a PDF" opens it and prints that one.
    await page.click("#switchView");
    await say(page, "create the invoice");
    await say(page, "yes");
    await page.waitForFunction(() => /TEST1234 created/.test(document.getElementById("status").textContent));
    await page.evaluate(() => {
      const f = document.getElementById("pastPreview");
      f.addEventListener("load", () => (f.contentWindow.print = () => window.__printed.push(f.contentDocument.title)));
    });
    await say(page, "henry's last invoice as a pdf");
    await page.waitForFunction(() => window.__printed.length === 1, { timeout: 3000 }).catch(() => {});
    expect((await page.evaluate(() => window.__printed[0])) === "invoice-TEST1234", "printed: " + (await page.evaluate(() => window.__printed)));
  },

  /** Wide screens: the speak panel floats bottom-right, starts minimised, and remembers being opened. */
  async desktopDock() {
    const { page } = await open({ width: 1280, height: 900 });
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.waitForSelector("#app:not([hidden])");
    const minimised = () => page.$eval("#dock", (d) => d.classList.contains("min"));
    expect(await minimised(), "desktop didn't start minimised");
    expect(await visible(page, "#speak") && (await visible(page, "#openDock")) && !(await visible(page, "#sayText")), "minimised shows the key and the open button only");
    expect((await page.$eval("#openDock", (b) => b.getAttribute("aria-label"))) === "Open typing panel", "open button label");
    const box = await page.$eval("#dock", (d) => { const r = d.getBoundingClientRect(); return [innerWidth - r.right, innerHeight - r.bottom]; });
    expect(box[0] === 24 && box[1] === 24, "not 24 in from the corner: " + box);
    await page.screenshot({ path: OUT + "desktop-dock-min.png" });
    // Tap to speak works minimised; the Undo note opens the panel, without remembering that.
    await say(page, "henry dev work");
    expect(!(await minimised()) && (await visible(page, "#undo")), "a note didn't open the panel");
    expect((await page.evaluate(() => localStorage.getItem("speakPanel"))) === null, "a note stored the open state");
    await page.reload();
    await page.waitForSelector("#app:not([hidden])");
    expect(await minimised(), "opened by a note, came back open");
    // Opening it is remembered.
    await page.click("#openDock");
    expect(!(await minimised()) && (await visible(page, "#sayText")), "open button didn't open");
    await page.reload();
    await page.waitForSelector("#app:not([hidden])");
    expect(!(await minimised()) && (await text(page, ".dock-head span")) === "Speak or type", "opened panel didn't stay open");
    const w = await page.$eval("#dock", (d) => d.getBoundingClientRect().width);
    expect(w === 360, "panel width " + w);
    await page.screenshot({ path: OUT + "desktop-dock-open.png" });
    // Minimise, reload: still minimised.
    await page.click("#minimise");
    await page.reload();
    await page.waitForSelector("#app:not([hidden])");
    expect(await minimised(), "minimised panel came back open");
    // Phones keep the full-width bar whatever was stored.
    await page.setViewport({ width: 390, height: 844 });
    expect(await visible(page, "#sayText") && !(await visible(page, "#openDock")), "phone shows the bar");
    await page.evaluate(() => localStorage.clear());
  },

  async touch() {
    const { page, state } = await open();
    const on = (p) => page.$eval(`[data-page=${p}]`, (e) => !e.hidden);
    expect(await on("client") && (await text(page, ".steps [aria-current=step]")) === "1 Client", "starts on Client");
    await page.type("#recipientName", "New Co");
    await page.type("#recipientEmail", "a@new.co");
    await page.screenshot({ path: OUT + "page-client.png" });
    await tap(page, "[data-page=client] [data-next]");
    expect(await on("items") && page.url().endsWith("#items"), "Next didn't open Items");
    await page.type(".item [data-name=description]", "Design");
    await page.type(".item [data-name=quantity]", "2");
    await page.click("#addItem");
    await page.select(".item:nth-child(2) [data-name=billingType]", "units");
    expect(await page.$eval(".item:nth-child(2) [data-name=unitPrice]", (e) => e.value) === "", "units kept the hourly rate");
    await page.click(".item:nth-child(2) [data-name=remove]");
    expect(await text(page, "#total") === "£80.00", "total after touch edits");
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: OUT + "page-items.png" });
    await tap(page, "[data-page=items] [data-next]");
    expect(await on("review"), "Next didn't open Review");
    expect(await text(page, "#reviewName") === "New Co" && (await text(page, "#reviewItems")).includes("Design"), "Review summary");
    await page.screenshot({ path: OUT + "page-review.png" });
    // Edit from Review: the page's main button returns straight to Review.
    await tap(page, "[data-page=review] a[href='#edit-client']");
    expect(await on("client"), "Edit didn't open Client");
    expect(await text(page, "[data-page=client] [data-next]") === "Back to review", "no Back to review");
    await page.$eval("#recipientName", (e) => (e.value = ""));
    await page.type("#recipientName", "New Co Ltd");
    await page.screenshot({ path: OUT + "page-edit-client.png" });
    await tap(page, "[data-page=client] [data-next]");
    expect(await on("review") && (await text(page, "#reviewName")) === "New Co Ltd", "didn't return to Review with the change");
    // Browser Back moves between pages; the step bar jumps anywhere.
    await page.goBack();
    await page.waitForFunction(() => !document.querySelector("[data-page=client]").hidden);
    await page.click(".steps a[data-step=items]");
    await page.waitForFunction(() => !document.querySelector("[data-page=items]").hidden);
    await page.click(".steps a[data-step=review]");
    await page.waitForFunction(() => !document.querySelector("[data-page=review]").hidden);
    await page.click("#previewBtn");
    await page.waitForSelector("#result:not([hidden])");
    expect(state.calls.includes("POST invoice preview"), "preview");
    expect(await page.$eval("#pdfActions", (e) => e.hidden), "Save PDF offered for a preview");
  },
};

// Layout and accessibility checks, phone and desktop.
async function checks(size, tag) {
  const { page, errors } = await open(size);
  await say(page, "henry dev work");
  for (const p of ["client", "items", "review", "invoices", "inv-OLD00001"]) {
  await page.evaluate((p) => (location.hash = p), p);
  await page.waitForFunction((p) => !document.querySelector(`[data-page=${p.startsWith("inv-") ? "past" : p}]`).hidden, {}, p);
  await page.waitForFunction(() => !/^Loading/.test(document.getElementById("listStatus").textContent + document.getElementById("pastNote").textContent));
  const r = await page.evaluate(() => {
    const over = document.scrollingElement.scrollWidth - innerWidth;
    const small = [...document.querySelectorAll("button, input, select, a")]
      .filter((e) => e.offsetParent && !e.closest("dialog:not([open])"))
      .map((e) => [e.id || e.dataset.name || e.textContent.trim(), e.getBoundingClientRect()])
      .filter(([, b]) => b.height < 44 || b.width < 44)
      .map(([n, b]) => `${n} ${Math.round(b.width)}×${Math.round(b.height)}`);
    const font = getComputedStyle(document.body).fontFamily;
    const radius = [...document.querySelectorAll("*")].filter((e) => parseFloat(getComputedStyle(e).borderRadius) > 0).map((e) => e.tagName);
    const looping = document.getAnimations().filter((a) => a.effect?.getTiming().iterations === Infinity).length;
    return { over, small, font, radius, looping, speakLabel: document.getElementById("speak").textContent.trim(), speakLabelAttr: document.getElementById("speak").getAttribute("aria-label") };
  });
  const at = `${tag} ${p}`;
  expect(r.over <= 0, `${at}: scrolls sideways by ${r.over}px`);
  expect(!r.small.length, `${at}: targets under 44: ${r.small.join(", ")}`);
  expect(r.font.startsWith("Archivo"), `${at}: font ${r.font}`);
  expect(!r.radius.length, `${at}: rounded corners on ${r.radius.join(", ")}`);
  expect(!r.looping, `${at}: looping animations`);
  expect(r.speakLabel === "Tap to speak" && r.speakLabelAttr === null, `${at}: Speak button name: ${r.speakLabel}`);
  }
  await page.evaluate(() => (location.hash = "client"));
  expect(await page.evaluate(() => document.fonts.check("700 20px 'Archivo Dial'")), `${tag}: Archivo Dial not loaded`);
  expect(!errors.length, `${tag}: page errors: ${errors.join("; ")}`);
  await page.screenshot({ path: `${OUT}${tag}.png`, fullPage: true });
}

// WCAG contrast of the token pairs the app uses.
function contrast(a, b) {
  const lum = (hex) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const results = [];
const only = process.env.ONLY?.split(",");
for (const [name, fn] of Object.entries(journeys)) {
  if (only && !only.includes(name)) continue;
  try { await fn(); results.push(`ok   ${name}`); } catch (e) { results.push(`FAIL ${name}: ${e.message}`); }
}
for (const [size, tag] of [[{ width: 390, height: 844 }, "phone"], [{ width: 320, height: 640 }, "small-phone"], [{ width: 1280, height: 900 }, "desktop"]]) {
  try { await checks(size, tag); results.push(`ok   checks ${tag}`); } catch (e) { results.push(`FAIL checks ${tag}: ${e.message}`); }
}
for (const [fg, bg, name] of [["#1B1A12", "#FFFFFF", "ink on paper"], ["#5A5843", "#FFFFFF", "soft on paper"], ["#1B1A12", "#F5CB00", "ink on signal"], ["#B3261E", "#FFFFFF", "error on paper"], ["#1B1A12", "#E7E5DA", "ink on grey"]]) {
  const c = contrast(fg, bg);
  results.push(`${c >= 4.5 ? "ok  " : "FAIL"} contrast ${name} ${c.toFixed(1)}:1`);
}

await browser.close();
server.close();
console.log(results.join("\n"));
process.exit(results.some((r) => r.startsWith("FAIL")) ? 1 : 0);
