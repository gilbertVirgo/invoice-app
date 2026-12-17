const path = require("path");
const ejs = require("ejs");

const { COMPANY, STYLE } = require("./config");
const formatCurrency = require("./formatCurrency");
const formatDate = require("./formatDate");

// Render templates/invoice.ejs to an HTML string. Shared by the CLI (puppeteer)
// and the web app (browser print).
function renderInvoice(invoiceData) {
  const total = invoiceData.items.reduce(
    (sum, item) => sum + item.quantity * item.unitPrice,
    0,
  );

  // Determine if all items use the same billing type
  const billingTypes = invoiceData.items.map(
    (item) => item.billingType || "units",
  );
  const allSameType = billingTypes.every((type) => type === billingTypes[0]);
  const billingType = allSameType ? billingTypes[0] : "mixed";

  return ejs.renderFile(
    path.join(__dirname, "..", "templates", "invoice.ejs"),
    {
      invoiceData,
      total,
      billingType,
      COMPANY,
      STYLE,
      formatCurrency,
      formatDate,
    },
    { async: true },
  );
}

module.exports = renderInvoice;
