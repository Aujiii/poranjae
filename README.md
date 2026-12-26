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
   HOST_TOKEN=a-long-random-string PORTONE_API_SECRET=... PORTONE_WEBHOOK_SECRET=... npm start
   ```
   - `PORTONE_API_SECRET`: from PortOne's console, under API keys. **Never put it in the browser files.**
   - `PORTONE_WEBHOOK_SECRET`: from PortOne's console, under webhooks.
   - `HOST_TOKEN`: what you type into `host.html`.
   - Optional: `PORT` (default 8000) and `DATA_FILE` (default `server/data/bookings.json`; **back this file up**).

   The server also serves the website itself, so a single small Node host is enough: Railway, Render, Fly.io, or a small VPS. It must run on HTTPS.
4. **Webhook.** In PortOne's console, point the webhook to `https://your-domain/api/portone/webhook`. Use webhook version V2.
5. **Test with real cards on test channels.** Do a full booking with each method, then a date change and a cancellation, and check that the refunds appear in PortOne's console.

Run the server tests with `cd server && npm test`. They use a stand-in for PortOne's API.

## Airbnb calendar sync

Both directions run on the server, so they start working once it's hosted (GitHub Pages can't do this).

- **Airbnb → this site.** Set `AIRBNB_ICAL_34` to the house's Airbnb export link (Airbnb: Calendar → Availability → Connect calendars → Export calendar). The server reads it every 15 minutes (`SYNC_MINUTES` to change). Those nights can't be booked here. If Airbnb can't be reached, the last result stays in place. Keep the link out of the repository: anyone with it can read the calendar.
- **This site → Airbnb.** Set `CALENDAR_KEY` to a long random string. The host page then shows a link like `https://your-domain/calendar/poranjae-34.ics?key=…`. In Airbnb, go to Connect calendars → Import calendar and paste it. It lists confirmed bookings ("Reserved", no guest names) and closed dates. Nights imported from Airbnb are left out, so nothing echoes back.
- **The gap.** Airbnb re-reads imported calendars every few hours, and that timing is Airbnb's, not ours. A booking made here can still clash with one made on Airbnb in the meantime. If Airbnb's booking lands first, this site refunds the guest automatically when they finish paying. If ours lands first, Airbnb's own booking has to be cancelled by hand. Keep Airbnb's "Advance notice" at a day or more to make this rarer.

## Booking emails

The server sends from Gmail: a confirmation, date-change or cancellation email to the guest, in English or Korean depending on how they booked, and a copy to you with the guest's details. Replies go to you.

1. Turn on 2-Step Verification on the Gmail account, then create an **app password** at myaccount.google.com → Security → App passwords.
2. Set `MAIL_USER=poranjae1934@gmail.com` and `MAIL_APP_PASSWORD=<the 16 letters>` on the server only. Never put it in the repository or a chat. Optional: `HOST_EMAIL` if host notices should go elsewhere.
3. Set `PUBLIC_URL=https://your-domain`, so the emails link to Manage Reservation.

If sending fails, the booking still goes through and its history on the host page says "Email not sent". Gmail allows about 500 emails a day, which is plenty. The wording is in `server/lib/mail.js`. Check-in details will be added there once they're ready.

## Hosting on Render

`render.yaml` sets everything up: a Node server in Singapore with a 1 GB disk for bookings. Render takes a daily snapshot of the disk.

1. Sign in at render.com with GitHub and allow access to this repository.
2. **New → Blueprint**, then pick `poranjae`. Render reads `render.yaml`.
3. It asks for the values marked secret. Fill in what you have and leave the rest empty:
   - `PUBLIC_URL`: put `https://poranjae.onrender.com` for now (Render shows the real address after the first deploy; use your domain later).
   - `AIRBNB_ICAL_34`: the Airbnb export link.
   - `MAIL_APP_PASSWORD`: the Gmail app password.
   - `PORTONE_*`: later.
4. **Apply.** The first build takes a few minutes. Every push to `main` redeploys.
5. Under the service's **Environment** tab you'll find `HOST_TOKEN` (the host page passcode) and `CALENDAR_KEY`, both generated. The calendar link for Airbnb is
   `PUBLIC_URL/calendar/poranjae-34.ics?key=CALENDAR_KEY`.
6. **Domain.** Under Settings → Custom Domains, add it and create the DNS records Render shows at your registrar. HTTPS is automatic. Then update `PUBLIC_URL`.

Cost: the Starter plan (needed for the disk) is about US$7 a month, plus a few cents for the disk. The free plan can't keep files, so bookings would be lost.

While `config.js` is on `"demo"`, the Render copy of the site still uses demo bookings, and its host page shows the demo view. Use the link from step 5 for Airbnb. Once PortOne is in and `payment.provider` is `"portone"`, the host page shows the sync status and the link itself.

## Server settings (all environment variables)

| Name | Needed | What |
|---|---|---|
| `HOST_TOKEN` | yes | Passcode for `host.html` |
| `DATA_FILE` | yes on a host | Booking store, on a persistent disk. Back it up |
| `PUBLIC_URL` | recommended | `https://your-domain`, used in emails and the Airbnb link |
| `CALENDAR_KEY` | for Airbnb | Secret part of the calendar link for Airbnb |
| `AIRBNB_ICAL_34` | for Airbnb | Airbnb's export link for each house |
| `MAIL_USER`, `MAIL_APP_PASSWORD`, `HOST_EMAIL` | for emails | Gmail sender and app password |
| `PORTONE_API_SECRET`, `PORTONE_WEBHOOK_SECRET` | for payments | Without them the server runs, but paying online says "contact us" |
| `PORT`, `SYNC_MINUTES` | no | Defaults 8000 and 15 |

Until PortOne is ready, the server can still go live with Airbnb sync and emails, while `config.js` stays on `"demo"`. Bookings and sync need `payment.provider: "portone"`, so switch it once PortOne is in.

### What's been verified, and what hasn't
- **Verified:** the PortOne calls and fields match PortOne's official SDK packages (`@portone/browser-sdk` and `@portone/server-sdk` 0.20.x). The full flow was tested in a browser against this server, with only PortOne's API replaced by a stand-in.
- **Not verified:** nothing has run against a real PortOne account, because none is connected. Do step 5 before taking real bookings. In particular, check how Eximbay and PayPal behave in their test channels: required customer fields, currency, and refund timing.

### Before launch
- The booking store is a JSON file. That's fine for a house or two on one server. If you run several server copies, move to a database.
- Check-in details (door code, directions) aren't in the emails yet. Add them to `server/lib/mail.js`, or send them separately a few days before arrival.
- Rate-limit `/api/bookings/lookup` at your host or proxy.
- **Content to check:** prices in `config.js` are placeholders. Check the About and FAQ text, which assumes heating and air-conditioning, no parking and so on, plus the house rules and contact details.
- **Legal:** Korean lodging sites usually need a business registration number in the footer and a privacy policy. Collecting foreign guests' data through Eximbay or PayPal also needs consent wording. Ask PortOne or your provider for their template.

## Customize
- Prices, fees, minimum and maximum stay, cancellation policy and the date-change cutoff are all in `js/config.js`.
- Photos are in `assets/photos/` (`slide-1.jpg` … `slide-9.jpg`). `slideFirst` sets the opening photo; the rest are shuffled.
- **Gallery** (`gallery.html`): photos are grouped by space in `gallery` in `js/config.js`. There are 11 rooms under `spaces` (entrance, study and sofa room, kitchen and dining, both bedrooms, the three bathrooms, jacuzzi, sarangbang, courtyard) and 5 groups under `details` (lamps and light, hanji, wooden joinery, giwa and stone, ironwork and other details). Put photos in `assets/gallery/` and add a line under the right room: `{ src: "assets/gallery/kitchen-1.jpg", caption: "…" }`. A room shows up as soon as it has a photo. Add `featured: true` to put a photo in the homepage's "Explore the house" strip. Korean captions go in `js/i18n-ko.js`.
- **Shuttle**: `shuttle` in `js/config.js` holds the price per ride (₩95,000) and how many days before check-in guests can still add, change or remove rides online (2). Shuttle rides are part of the booking total, so the cancellation policy covers them too.
- **Reviews**: guests can review their stay from Manage Reservation once it has begun. Each review waits on the host page until you publish it. Airbnb and Google reviews are copied in by hand, either on the host page (once the server is live) or in `reviews.items` in `js/config.js`. Set `reviews.airbnbUrl` to your listing so the homepage links to it. The reviews section stays hidden until there's at least one. Neither Airbnb nor Google lets a website pull reviews automatically; Google's Places API can show up to 5 with a paid API key, which can be added later.
- **Add to calendar**: after booking, guests can add the stay to Google Calendar, or download a calendar file for Apple Calendar and Outlook. The same file is attached to every confirmation, change and cancellation email. It always has the same ID for a booking, so Apple Calendar and Outlook update the existing entry; Google Calendar may add a second one.
- Motion: scroll reveals, parallax and the tucking top bar live in `motion()` in `js/core.js` (selectors `HEADINGS` and `BLOCKS`). They switch off for visitors who ask their device for reduced motion.
- After changing any CSS or JS file, bump the `?v=` number on the `<link>` and `<script>` tags in every `.html` page so visitors' browsers fetch the new files instead of an old cached copy.
- Logo: `assets/logo.svg` (also drawn inline in the top bar, menu and footer, and used as the favicon via `assets/favicon.svg`).
- Guests: `baseGuests` (6) are included in the rate; up to `maxGuests` (8) can book, paying `extraGuestFee` per extra guest per night.
- Languages: English and Korean, switchable in the menu. Korean text is in `js/i18n-ko.js`, keyed by the English text. **Have a native speaker review it before launch.** The host page stays in English.
- Currencies: the menu lets guests view prices in KRW, USD, EUR, JPY or CNY using the placeholder rates in `displayCurrencies`. This is display only; guests are always charged in KRW, and the summary says so.
- Contact details, including the Instagram link, are in `contact`.
- Poranjae 36: set `status: "open"` and fill in its details when it's ready.
