# Invoice web app: design

Everything else comes from `~/design-system` (`DESIGN.md`, `VOICE.md`). `public/tokens.css` and `public/fonts/` are
copies from there; don't edit them here.

**Yellow means:** the Speak key is listening. Nothing else in the app is yellow.

**The one large thing:** New invoice: the invoice total. Log in: none (see the proposal in
`docs/house-style-audit.md`).

**Words:** use these and no synonyms on screen.

| Word | Means | Not |
|---|---|---|
| invoice | the whole document, and what gets created and saved | bill |
| client | who the invoice is for | recipient, customer, bill to |
| item | one line on the invoice | line, line item, entry |
| hours, rate | an item billed by time: hours × rate | time, hourly rate |
| units, price | an item billed by quantity: quantity × price | unit price, cost |
| quantity | how many units | qty |
| total | the sum of all items | amount due, grand total |
| amount | one item's quantity × rate or price | subtotal |
| preview | show the invoice without creating it | draft |
| create | give the invoice a number and keep it in Invoices (can't be undone) | generate, save |
| Invoices | the list of created invoices, newest first; open one to Save PDF again | history, archive, records |
| New invoice | the invoice being written (Client, Items, Review) | draft, form |
| Save PDF | print the created invoice to a PDF | download, export |
| Client, Items, Review | the three pages, in that order, named in the step bar | steps, sections, summary |
| Edit | go from Review to a page to change it; that page then offers Back to review | change, modify |

The printed invoice (`templates/invoice.ejs`) is the client's document and keeps its own wording
("Bill to", "Qty", "Unit price").
