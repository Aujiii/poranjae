# Poranjae — website

A static site for a premium hanok stay. It's plain HTML, CSS and JS with no build step.

| Page | What it does |
|---|---|
| `index.html` | The homepage from the design: photo slideshow with a flat-bar indicator, a sliding Poranjae 34/36 toggle, a "Coming Soon" state for 36, and date selection that carries into booking |
| `booking.html` | Four steps: **Stay** (dates and guests) → **Details** → **Payment** → **Confirmed**. It has a live price summary, a reservation code and an "Add to Calendar" (.ics) button |
| `manage.html` | Guests enter their code and email to see the booking. They can **change dates** (paying or being refunded the difference), **update details**, or **cancel** with a refund calculated from the policy |
| `about.html` | Story, timeline, craft, both houses, neighbourhood, house rules and FAQ |
| `host.html` | Host dashboard (not linked from the site): stats, reservation list, host cancel with full refund, CSV export and **closing dates** |

## Run locally

```bash
cd poranjae && python3 -m http.server 8000
```
Then open http://localhost:8000. The default host passcode is `poranjae`; it's set in `js/config.js`.

## Customize

Everything you'd normally change is in **`js/config.js`**:
- prices: weeknight, weekend (Fri/Sat), cleaning fee, extra-guest fee and weekly discount
- minimum and maximum nights, maximum guests, check-in and check-out times
- the cancellation/refund schedule, contact details and the host passcode
- Poranjae 36: change `status` from `"coming-soon"` to `"open"` and fill in its details

**Photos:** add your photos to `assets/photos/` as `slide-1.jpg` … `slide-8.jpg`. Until then, each slide shows a warm gradient.

**Logo:** the top bar shows the text "PORANJAE". You can replace it in `chrome()` inside `js/core.js`.

## ⚠️ Before going live

### 1. Reservations need a server
For now, bookings are saved in the visitor's **browser** (localStorage), so the whole flow can be tested without a server. In practice this means:
- a booking made on one device **can't be seen** on another, or on the host page from your computer
- two guests could book the same dates on different devices

All storage goes through the `Store` object in `js/core.js`: `all`, `get`, `find`, `upsert`, `unavailableNights` and `hostBlocks`. Point those functions at a real backend and the pages work unchanged. Supabase or Firebase are good fits, or a small Node API with a database. That backend also needs to:
- check availability again inside a transaction before saving
- send confirmation emails
- protect the host page with a real login (the passcode only keeps casual visitors out)

### 2. Payments
`payment.provider` is set to `"demo"`, so **no money is charged**. The booking page shows a "Demo mode · no charge" badge.

`js/payment.js` contains a **Toss Payments** adapter. Toss covers Korean and foreign cards, KakaoPay, NaverPay and Toss Pay. Card details go to Toss's hosted window and never touch your site. To switch it on:
1. Set `payment.provider = "toss"` and add your `clientKey`.
2. Add a server route at `payment.toss.confirmEndpoint` that calls Toss's confirm API using your **secret key**, which must never be put in the browser:
   ```
   POST https://api.tosspayments.com/v1/payments/confirm
   Authorization: Basic base64(SECRET_KEY + ":")
   { paymentKey, orderId, amount }
   ```
   Only save the reservation as paid after this call succeeds.
3. Refunds go through Toss's cancel API from the same server.

The Toss adapter is a **starting point and has not been tested against a live Toss account**. Check it against Toss's current docs and test it in their sandbox. Stripe is an option if you'd rather use it for international guests: only `charge` and `refund` in `payment.js` need changing.

### 3. Content to check
I drafted the About and FAQ copy from your homepage text, so check every line before launch. These are assumptions:
- heating and air-conditioning, no private parking, a travel cot on request
- slippers provided, no pets, the house rules
- the list of craft features (timber frame, giwa, hanji, ondol). Keep only the ones that are true of your restoration.
- the nearby places, which are marked "nearby" rather than given walking times

Prices and fees in `config.js` are placeholders. Replace the contact email and phone too.

### 4. Korean legal requirements
Lodging businesses in Korea usually need a registration number and business details in the footer, plus a privacy policy for the guest data you collect. Confirm what applies to your licence type.
