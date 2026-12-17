const renderInvoice = require("./renderInvoice");

// Headless Chrome: on Netlify (AWS Lambda) the Linux build from @sparticuz/chromium,
// locally the Chrome that puppeteer downloaded.
async function launch() {
  if (!process.env.AWS_LAMBDA_FUNCTION_NAME) return require("puppeteer").launch({ headless: "new" });
  const { default: chromium } = await import("@sparticuz/chromium");
  return require("puppeteer-core").launch({
    args: chromium.args,
    executablePath: await chromium.executablePath(),
    headless: "shell",
  });
}

// The invoice as PDF bytes, A4 with the same margins the old CLI used.
async function generatePDF(invoiceData) {
  const html = await renderInvoice(invoiceData);
  const browser = await launch();
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "load" });
    return Buffer.from(
      await page.pdf({
        format: "A4",
        printBackground: true,
        margin: { top: "12mm", right: "12mm", bottom: "14mm", left: "12mm" },
      }),
    );
  } finally {
    await browser.close();
  }
}

module.exports = generatePDF;
