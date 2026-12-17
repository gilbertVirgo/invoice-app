// Run: npm test
const test = require("node:test");
const assert = require("node:assert");
const { cleanActions } = require("../public/assistant");

test("keeps good actions, drops bad ones and stray fields", () => {
  assert.deepStrictEqual(
    cleanActions([
      { type: "set_client", name: " Henry Silk ", email: "h@x.co", hack: 1 },
      { type: "add_item", description: "Dev work", quantity: 2.5 },
      { type: "add_item", description: "", quantity: 1 },
      { type: "update_item", item: 1 },
      { type: "update_item", quantity: 3 },
      { type: "remove_item", item: 0 },
      { type: "send_money" },
      { type: "create_invoice", name: "x" },
      { type: "answer", text: "" },
      { type: "add_item", description: "Widgets", billing: "units", quantity: -1, price: 15 },
    ]),
    [
      { type: "set_client", name: "Henry Silk", email: "h@x.co" },
      { type: "add_item", billing: "hours", description: "Dev work", quantity: 2.5 },
      { type: "update_item", quantity: 3 },
      { type: "remove_item" },
      { type: "create_invoice" },
      { type: "add_item", billing: "units", description: "Widgets", price: 15 },
    ],
  );
  assert.deepStrictEqual(cleanActions("nope"), []);
});

test("open_invoice needs a well-formed number", () => {
  assert.deepStrictEqual(
    cleanActions([{ type: "open_invoice", number: " hk1n4rl3 " }, { type: "open_invoice" }, { type: "open_invoice", number: "../x" }, { type: "show_invoices", number: "x" }]),
    [{ type: "open_invoice", number: "HK1N4RL3" }, { type: "show_invoices" }],
  );
});
