const inquirer = require("inquirer");
const ora = require("ora");
const { getExistingRecipients } = require("./sheets");

const BACK = Symbol("back");
const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Ask one question. When going back is allowed, lists get a "← Back" choice
// and text inputs accept "<".
async function ask(q, canGoBack) {
  if (canGoBack && q.type === "list") {
    q = {
      ...q,
      choices: [...q.choices, new inquirer.Separator(), { name: "← Back", value: BACK }],
    };
  }
  if (canGoBack && q.type === "input") {
    const validate = q.validate;
    q = { ...q, validate: (x) => x.trim() === "<" || !validate || validate(x) };
  }
  const { answer } = await inquirer.prompt([{ ...q, name: "answer" }]);
  return answer === BACK || (q.type === "input" && answer.trim() === "<") ? BACK : answer;
}

async function promptForInvoiceDetails() {
  // Fetch existing recipients from Google Sheet
  let existingRecipients = [];
  const spinner = ora("Loading existing recipients...").start();
  try {
    existingRecipients = await getExistingRecipients();
    if (existingRecipients.length > 0) {
      spinner.succeed(
        `Found ${existingRecipients.length} existing recipient${existingRecipients.length === 1 ? "" : "s"}`,
      );
    } else {
      spinner.info("No existing recipients found");
    }
  } catch (err) {
    spinner.fail("Could not fetch existing recipients");
    console.warn(err.message);
  }

  console.log('Tip: choose "← Back" or type < to return to the previous question.\n');

  // Answers persist when going back, so they show up as defaults.
  const s = { i: 0, items: [] };
  const cur = () => (s.items[s.i] ??= {});

  // Ask, store answer in obj[key] (previous answer as default).
  const put = async (obj, key, q, canGoBack) => {
    const v = await ask({ ...q, default: obj[key] ?? q.default }, canGoBack);
    if (v !== BACK) obj[key] = v;
    return v;
  };
  const then = (next) => (v) => (v === BACK ? BACK : next);
  const positive = (msg) => (x) => parseFloat(x) > 0 || msg;
  const nonNegative = (msg) => (x) => parseFloat(x) >= 0 || msg;

  // Each step asks one question and returns the next step's name (or BACK).
  const steps = {
    mode: (b) =>
      put(s, "mode", {
        type: "list",
        message: "Recipient:",
        choices: [
          { name: "Select existing recipient", value: "existing" },
          { name: "Enter new recipient", value: "new" },
        ],
      }, b).then((v) => (v === BACK ? BACK : v === "existing" ? "pick" : "name")),

    pick: (b) =>
      put(s, "recipient", {
        type: "list",
        message: "Select recipient:",
        choices: existingRecipients.map((r) => ({ name: `${r.name} (${r.email})`, value: r })),
      }, b).then(then("billingType")),

    name: (b) =>
      put(s, "recipientName", {
        type: "input",
        message: "Recipient name:",
        validate: (x) => x.trim().length > 0 || "Name cannot be empty",
      }, b).then(then("email")),

    email: (b) =>
      put(s, "recipientEmail", {
        type: "input",
        message: "Recipient email:",
        validate: (x) => emailRegex.test(x) || "Please enter a valid email address",
      }, b).then(then("billingType")),

    billingType: (b) =>
      put(cur(), "billingType", {
        type: "list",
        message: `Billing type (item ${s.i + 1}):`,
        choices: [
          { name: "Hours worked (time-based)", value: "hours" },
          { name: "Unit price (quantity-based)", value: "units" },
        ],
        default: "hours",
      }, b).then(then("description")),

    description: (b) =>
      put(cur(), "description", {
        type: "input",
        message: "Item description:",
        validate: (x) => x.trim().length > 0 || "Description cannot be empty",
      }, b).then(then("quantity")),

    quantity: (b) => {
      const hours = cur().billingType === "hours";
      return put(cur(), "quantity", {
        type: "input",
        message: hours ? "Hours worked:" : "Quantity:",
        validate: positive(hours ? "Hours must be greater than 0" : "Quantity must be greater than 0"),
      }, b).then(then("unitPrice"));
    },

    unitPrice: (b) => {
      const hours = cur().billingType === "hours";
      return put(cur(), "unitPrice", {
        type: "input",
        message: hours ? "Hourly rate (£):" : "Unit price (£):",
        default: hours ? "40" : undefined,
        validate: nonNegative(hours ? "Rate must be 0 or greater" : "Price must be 0 or greater"),
      }, b).then(then("more"));
    },

    more: async (b) => {
      const v = await ask({
        type: "list",
        message: "Add another item?",
        choices: [
          { name: "No, generate invoice", value: false },
          { name: "Yes, add another item", value: true },
        ],
      }, b);
      if (v === BACK) return BACK;
      if (!v) return "done";
      s.i++;
      return "billingType";
    },
  };

  const history = [];
  let step = existingRecipients.length > 0 ? "mode" : "name";
  while (step !== "done") {
    const i = s.i;
    const next = await steps[step](history.length > 0);
    if (next === BACK) {
      ({ step, i: s.i } = history.pop());
    } else {
      history.push({ step, i });
      step = next;
    }
  }

  const recipient =
    s.mode === "existing"
      ? { recipientName: s.recipient.name, recipientEmail: s.recipient.email }
      : { recipientName: s.recipientName, recipientEmail: s.recipientEmail };

  return {
    ...recipient,
    items: s.items.slice(0, s.i + 1).map((it) => ({
      description: it.description,
      quantity: parseFloat(it.quantity),
      unitPrice: parseFloat(it.unitPrice),
      billingType: it.billingType,
    })),
  };
}

module.exports = promptForInvoiceDetails;
