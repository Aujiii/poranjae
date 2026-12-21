# Poranjae — website

A site for a premium hanok stay. The pages are plain HTML, CSS and JS. Real payments run through **PortOne**, which needs a small Node server.

| Page | What it does |
|---|---|
| `index.html` | Homepage from the design: photo slideshow, sliding 34/36 toggle, "Coming Soon" for 36, and a calendar whose dates carry into booking |
| `booking.html` | Stay → Details → Payment → Confirmed. Korean and international payment methods are grouped |
| `manage.html` | Guests use their code and email to change dates (paying or getting back the difference), update details, or cancel with a refund under the policy |
| `about.html` | Story, timeline, craft, houses, neighbourhood, house rules, FAQ |
| `host.html` | Host dashboard (not linked from the site): reservations, refunds, closed dates, CSV export |

## Two modes

Switch between them with `payment.provider` in `js/config.js`.

| | `"demo"` (default) | `"portone"` |
|---|---|---|
| Charges money | No ("Demo mode · no charge" badge) | Yes |
| Needs the server | No; any static host works | Yes, `server/` |
| Where bookings live | That visitor's browser only | The server, shared across every device |
| Host sign-in | `hostPasscode` in config | `HOST_TOKEN` on the server |

## Payments: how it works

```
Guest picks a method ──► server prices the stay and holds the dates (20 min)
        │                    returns the exact PortOne request
        ▼
PortOne payment window (card details never touch this site)
        │
        ├─► browser: "done"  ─► server asks PortOne: PAID? right amount and currency?
        │                       yes → booking confirmed      no → refunded, not booked
        └─► PortOne webhook  ─► same check, so the booking is confirmed even if
                                the guest closes the tab after paying
```

| Guests | Methods | PortOne channel (provider contract) |
|---|---|---|
| Korean | Korean cards, KakaoPay, NaverPay, Toss Pay | `domestic`: Toss Payments, or KG Inicis, etc. |
| International | Visa, Mastercard, JCB, Amex, UnionPay | `international`: Eximbay |
| International (optional) | PayPal, charged in USD | `paypal`: PayPal (off by default) |

The server, not the browser, decides every amount: prices, date-change differences and refunds under the cancellation policy. The same `js/config.js` and `js/core.js` run on both sides, so the price shown is always the price charged. If someone pays a tampered amount, or the dates were taken while they were paying, the payment is refunded automatically.

## Going live

1. **PortOne account.** Sign up at admin.portone.io and connect the providers you've contracted: Toss Payments for domestic, Eximbay for foreign cards, and PayPal if wanted. Test them in PortOne's test mode first.
2. **`js/config.js`.**
   - Set `payment.provider: "portone"`.
   - Fill in `storeId` and each channel's `channelKey`. These two are public.
   - Confirm `international.currency` matches your Eximbay contract (KRW by default).
   - To use PayPal, set `paypal.enabled: true` and keep `krwPerUsd` up to date.
3. **Server** (Node 20+):
   ```bash
   cd server && npm install
   PORTONE_API_SECRET=... PORTONE_WEBHOOK_SECRET=... HOST_TOKEN=a-long-random-string npm start
   ```
   - `PORTONE_API_SECRET`: from PortOne's console, under API keys. **Never put it in the browser files.**
   - `PORTONE_WEBHOOK_SECRET`: from PortOne's console, under webhooks.
   - `HOST_TOKEN`: what you type into `host.html`.
   - Optional: `PORT` (default 8000) and `DATA_FILE` (default `server/data/bookings.json`; **back this file up**).

   The server also serves the website itself, so a single small Node host is enough: Railway, Render, Fly.io, or a small VPS. It must run on HTTPS.
4. **Webhook.** In PortOne's console, point the webhook to `https://your-domain/api/portone/webhook`. Use webhook version V2.
5. **Test with real cards on test channels.** Do a full booking with each method, then a date change and a cancellation, and check that the refunds appear in PortOne's console.

Run the server tests with `cd server && npm test`. They use a stand-in for PortOne's API.

### What's been verified, and what hasn't
- **Verified:** the PortOne calls and fields match PortOne's official SDK packages (`@portone/browser-sdk` and `@portone/server-sdk` 0.20.x). The full flow was tested in a browser against this server, with only PortOne's API replaced by a stand-in.
- **Not verified:** nothing has run against a real PortOne account, because none is connected. Do step 5 before taking real bookings. In particular, check how Eximbay and PayPal behave in their test channels: required customer fields, currency, and refund timing.

### Before launch
- The booking store is a JSON file. That's fine for two houses on one server. If you run several server copies, move to a database.
- Confirmation emails aren't sent yet. PortOne and the providers send their own payment receipts. Add your own email from the server (for example with Resend or SES) for check-in details.
- Rate-limit `/api/bookings/lookup` at your host or proxy.
- **Content to check:** prices in `config.js` are placeholders. Check the About and FAQ text, which assumes heating and air-conditioning, no parking and so on, plus the house rules and contact details.
- **Legal:** Korean lodging sites usually need a business registration number in the footer and a privacy policy. Collecting foreign guests' data through Eximbay or PayPal also needs consent wording. Ask PortOne or your provider for their template.

## Customize
- Prices, fees, minimum and maximum stay, cancellation policy and the date-change cutoff are all in `js/config.js`.
- Photos are in `assets/photos/` (`slide-1.jpg` … `slide-9.jpg`). `slideFirst` sets the opening photo; the rest are shuffled.
- Gallery (`gallery.html`): the photo list and captions are `gallery` in `js/config.js`. Put new photos in `assets/gallery/` and add a line per photo; Korean captions go in `js/i18n-ko.js`.
- Motion: scroll reveals, parallax and the tucking top bar live in `motion()` in `js/core.js` (selectors `HEADINGS` and `BLOCKS`). They switch off for visitors who ask their device for reduced motion.
- After changing any CSS or JS file, bump the `?v=` number on the `<link>` and `<script>` tags in every `.html` page so visitors' browsers fetch the new files instead of an old cached copy.
- Logo: `assets/logo.svg` (also drawn inline in the top bar, menu and footer, and used as the favicon via `assets/favicon.svg`).
- Guests: `baseGuests` (6) are included in the rate; up to `maxGuests` (8) can book, paying `extraGuestFee` per extra guest per night.
- Languages: English and Korean, switchable in the menu. Korean text is in `js/i18n-ko.js`, keyed by the English text. **Have a native speaker review it before launch.** The host page stays in English.
- Currencies: the menu lets guests view prices in KRW, USD, EUR, JPY or CNY using the placeholder rates in `displayCurrencies`. This is display only; guests are always charged in KRW, and the summary says so.
- Contact details, including the Instagram link, are in `contact`.
- Poranjae 36: set `status: "open"` and fill in its details when it's ready.
