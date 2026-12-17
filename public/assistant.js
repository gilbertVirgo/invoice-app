// The assistant's fixed set of actions, and the check run on them twice: by the server on what the model returns,
// and by the page before running them. Loaded by public/index.html and required by netlify/functions/api.js.
(function (root) {
  const TYPES = [
    "set_client", // {name, email?}
    "add_item", // {billing, description, quantity, price?}
    "update_item", // {item?, billing?, description?, quantity?, price?}
    "remove_item", // {item?}
    "preview",
    "create_invoice", // opens the confirm; never creates by itself
    "save_pdf",
    "log_out",
    "show_invoices", // the list of created invoices
    "open_invoice", // {number}: one created invoice, to reprint
    "new_invoice", // back to the invoice being written
    "answer", // {text}
  ];
  const BILLING = ["hours", "units"];

  const str = (v, max = 200) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
  const num = (v) => (typeof v === "number" && isFinite(v) && v >= 0 ? v : undefined);
  const pos = (v) => (Number.isInteger(v) && v >= 1 ? v : undefined);
  const drop = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

  // Keep only well-formed actions, with only their own fields. Anything else is dropped, never guessed at.
  function cleanActions(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const a of list.slice(0, 30)) {
      if (!a || !TYPES.includes(a.type)) continue;
      const billing = BILLING.includes(a.billing) ? a.billing : undefined;
      let c;
      switch (a.type) {
        case "set_client":
          c = drop({ type: a.type, name: str(a.name), email: str(a.email) });
          if (!c.name) continue;
          break;
        case "add_item":
          c = drop({ type: a.type, billing: billing || "hours", description: str(a.description), quantity: num(a.quantity), price: num(a.price) });
          if (!c.description) continue;
          break;
        case "update_item":
          c = drop({ type: a.type, item: pos(a.item), billing, description: str(a.description), quantity: num(a.quantity), price: num(a.price) });
          if (Object.keys(c).length <= (c.item ? 2 : 1)) continue; // nothing to change
          break;
        case "remove_item":
          c = drop({ type: a.type, item: pos(a.item) });
          break;
        case "open_invoice":
          c = { type: a.type, number: typeof a.number === "string" ? a.number.trim().toUpperCase() : "" };
          if (!/^[A-Z0-9]{1,20}$/.test(c.number)) continue;
          break;
        case "answer":
          c = drop({ type: a.type, text: str(a.text, 600) });
          if (!c.text) continue;
          break;
        default:
          c = { type: a.type };
      }
      out.push(c);
    }
    return out;
  }

  // The JSON schema the model must answer in (structured output). The model fills fields in this order, so `item`
  // comes right after `type`: listed last, "45 an hour for the dev work" came back with no price.
  const SCHEMA = {
    type: "object",
    additionalProperties: false,
    required: ["actions"],
    properties: {
      actions: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["type"],
          properties: {
            type: { type: "string", enum: TYPES },
            item: { type: "integer", description: "update_item/remove_item: 1-based item number; leave out for the last one" },
            name: { type: "string", description: "set_client: the client's name" },
            email: { type: "string", description: "set_client: the client's email, only if known" },
            billing: { type: "string", enum: BILLING, description: "add_item/update_item: hours (time) or units (things)" },
            description: { type: "string", description: "add_item/update_item: what the work or thing is" },
            quantity: { type: "number", description: "add_item/update_item: number of hours, or number of units" },
            price: { type: "number", description: "add_item/update_item: pounds per hour (the rate) or per unit" },
            number: { type: "string", description: "open_invoice: the invoice number, from context.invoices" },
            text: { type: "string", description: "answer only: the reply to a question" },
          },
        },
      },
    },
  };

  const api = { TYPES, cleanActions, SCHEMA };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Assistant = api;
})(this);
