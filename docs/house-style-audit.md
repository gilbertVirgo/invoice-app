# House style audit: invoice web app

Against `~/design-system` at 03ee26f (`VOICE.md`, `DESIGN.md`). Scope: the web app in `public/index.html` and
`netlify/functions/api.js`. The CLI is a terminal tool and is out of scope. Audited 2026-12-16, before any changes.

Screens: **Log in**, and **New invoice** (the form, with the preview or created invoice below it).

## Voice

Nothing in the app can be done by voice today: there is no Speak key, no assistant endpoint and no Undo.

| What a user can do | Voice today | Undo or confirm today | Notes |
|---|---|---|---|
| Log in | No | n/a | Speaking a password aloud is a bad idea. Propose a `VOICE.md` exception: the password field stays touch and keyboard only. |
| Log out | No | No | Reversible (log back in). Voice action: `log_out`, no Undo needed (the toast says so). |
| Pick an existing recipient | No | No | Voice: "for Henry Silk" should match the recipients list (rule 5: reuse names that exist). |
| Type a new recipient name and email | No | No | Speech-to-text mangles emails; best guess, shown for touch fix (rule 8). |
| Add an item | No | No | Voice: "2.5 hours of dev work" or "3 widgets at £15". Rambles with several items (rule 5). |
| Change an item's billing type, description, quantity or price | No | No | Vague words ("make that 3 hours") apply to the last item said or touched (rule 4). |
| Remove an item | No | No | Undo puts it back in place. |
| Preview | No | n/a | Read-only. |
| Create invoice (new number, row written to the Sheet) | No | **No confirm on tap either** | Can't be undone from the app: the Sheet row stays. Rule 3 exception: needs a confirm for tap *and* voice, filled in. |
| Save PDF (print dialog) | No | n/a | Opens the browser's print dialog; the system draws it. |
| Ask a question ("what's the total?", "who did I invoice last?") | No | n/a | Rule 6: answer card. The API only returns recipient names and emails, so answers are limited to the form and that list. |

Gaps by `VOICE.md` rule:
1. Voice reaches everything: nothing has a voice action.
2. One mic everywhere: no Speak key and no hold-to-talk shortcut.
3. Act, then Undo: no Undo anywhere; Create has no confirm.
4. Best guess: n/a until there's an assistant.
5. Rambles: n/a.
6. Questions get answers: no answer card.
7. Never lose words: n/a. Offline: the app can't create invoices offline (it needs the Sheet); simple form edits could still run locally.
8. Touch complete: yes, every field is editable by touch today.

The app doesn't send, email or upload invoices. The only thing that can't be undone is **Create invoice** (the Sheet
row and invoice number).

Server side, the assistant needs `ANTHROPIC_API_KEY` as a Netlify env var. Netlify Functions allow about 4 KB of env vars
in total and the Google service account JSON already uses most of it; check the total before deploying.

## Look

| Rule (`DESIGN.md`) | Where the app breaks it |
|---|---|
| Yellow means live | No yellow at all, and no meaning chosen yet. |
| One large thing per screen | None. The total is 16 px bold in the action row (`public/index.html:24`, `:59`). |
| Lines, no boxes | Items are rounded bordered boxes (`:20`); inputs have rounded corners (`:15`); the preview iframe has a border box (`:27`). |
| Two columns (92 pt labels) | Labels sit above fields in a 2- or 3-column grid (`:14`, `:19`, `:20`). |
| One word per thing | No words list. Mixed words: "Invoice", "New invoice", "Create invoice", "Preview", "Save PDF"; "Recipient" vs "Bill to" in the template. |
| Write state in words | Mostly fine; `.ok` / `.error` colours carry status but text says it too (`:25`, `:26`). `.ok` green (`#106b21`) is not a token. |
| Colour tokens only | Raw hex everywhere: `#111`, `#555`, `#bbb`, `#ddd`, `#f3f3f3`, `#b00020`, `#106b21`, `#fff` (`:10`–`:27`, `:69`). |
| Archivo, tabular figures | Helvetica, no tabular figures (`:10`). |
| Type steps 13/15/17/21/26, body 17, rem | Body 16 px, h1 24, h2 16, labels 13, all in px (`:10`–`:14`). |
| Sentence case, no uppercase labels | OK. |
| Space steps, side margin 16, targets 44 | Gaps 10 px (`:19`, `:20`), padding 8 px gives ~38 px buttons and inputs (`:15`). |
| Primary: ink fill; others: 2 pt ink outline; radius 0 | Others are grey-filled with 1 px `#bbb` border and 6 px radius (`:15`, `:16`). |
| Disabled 0.4 | 0.5 (`:18`). |
| Pressable cues | "+ Add item", "Remove", "Log out" are boxed buttons; should be underlined words (`:41`, `:54`, `:88`). Recipient and billing type selects are native: OK. |
| Speak key bottom-centre + hold shortcut | Missing. |
| Motion | `scrollIntoView({behavior: "smooth"})` ignores Reduce Motion (`:226`). No looping animations: OK. |
| Words: no em dashes or middle-dot joins | "— New recipient —" (`:46`). The invoice template's footer uses " · " (`templates/invoice.ejs`). |
| Never: cards, rounded corners | Item boxes (`:20`). |

The invoice itself (`templates/invoice.ejs`) is the printed document the client receives and must keep matching the
CLI. Proposed: leave it out of the house style, except possibly the middle dot in its footer. Gilbert to decide.

## Decisions for Gilbert

1. What yellow means here.
2. The one large thing on each screen (Log in, New invoice).
3. The words list.
4. Whether the printed invoice stays as it is.

## After (2026-12-16)

Decisions (Gilbert): yellow = the mic listening; the large thing = the invoice total; words = invoice, client, item,
total (full list in `DESIGN.md`); the printed invoice stays as it is.

Built:
- **Voice:** one Speak key bottom-centre (tap: until a pause; hold: until let go; Option+Space held on a keyboard), live
  words with Cancel, a typing field above it. One assistant (`/api/assistant`, `claude-haiku-5-5`, structured output)
  returns actions from a fixed set (`public/assistant.js`), checked on the server and again in the page. Every action
  runs through the function its button uses. Edits show one message with Undo for 6 s, which reverts the whole
  utterance. Questions get an answer card. On failure the words stay in the typing field with the reason and Retry.
- **Create invoice** now opens a confirm for tap and voice alike, filled in with client, items and total; "yes" or the
  button creates it.
- **Look:** tokens and Archivo copied in, lines not boxes, 92 px label column, 44 px targets, underlined actions,
  total in Archivo Dial, no raw hex, no rounded corners, smooth scroll only without Reduce Motion.

Checked by `node e2e/journeys.mjs` (fake speech, stand-in model, fake API): login gate, tap and talk, Undo, vague
"make that 3 hours", hold through a pause, Option+Space, Cancel, create by voice behind the confirm, tap confirm and
Cancel, question card, assistant failure keeps words and Retry, typing, touch edits; at 390, 320 and 1280 wide: no
sideways scroll, every target ≥ 44, Archivo loaded, no rounded corners, no looping animation, Speak key labelled;
contrast of every token pair used ≥ 4.5:1.

Not checked:
- **Real speech** on any device or browser (Safari's and Chrome's recognisers, iOS, mic permission prompts).
- **The real model** only through `netlify dev` with typed sentences, not end to end in the page: 11 sentences
  (client lookup, a ramble with a correction, "make that 3 hours", "45 an hour for the dev work", removing by name,
  a question, create, log out, a new client with a spoken email) all came back right in 0.5 to 2 s at effort `low`.
  Fix found on the way: structured output fills fields in schema order, so `item` must come right after `type`.
- **Offline** beyond the failure message: the app keeps the words and offers Retry, but doesn't run simple commands
  itself or queue them (rule 7). Every action here needs the server anyway, except form edits.
- Screen reader pass (labels are in place; not walked with VoiceOver).

Still breaking a rule: Log in has no large thing and no Speak key (see proposals).

## Proposed changes to `~/design-system`

1. **Sign-in screens** (`VOICE.md` rule 1–2, `DESIGN.md` rule 2): no Speak key before sign-in (the assistant is behind
   the password, and a password must never be spoken), and no large thing. Add this as an explicit exception.
2. **Web confirms** (`VOICE.md` rule 3): a modal `<dialog>` makes the Speak key inert, so "say yes" can't work. Say that
   on the web the confirm is a non-modal sheet above the dock.
3. **Web hold shortcut** (`DESIGN.md` Speak key): name one: Option+Space (Alt+Space) here.
4. **Online-only apps** (`VOICE.md` rule 7): when every action needs the server, keeping the words with Retry is enough.
5. **Fixed dock**: needs `scroll-padding-bottom` so controls scrolled into view aren't hidden under it. Worth a line in
   `DESIGN.md` for web.
