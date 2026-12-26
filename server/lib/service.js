// Booking + payment logic. The server is the source of truth for prices,
// availability and refunds; the browser never decides how much is charged
// or refunded.
import crypto from "node:crypto";
import { nightsToRanges } from "./ical.js";

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (msg) => new HttpError(400, msg);

export function createService({ PJ, db, portone, now = () => new Date(), notify = null, log = console }) {
  const { C, D, quote, validateStay, refundFor, PAY_METHODS, chargeAmount, cleanShuttle } = PJ;
  const S = db.data;
  S.external = S.external || {};
  S.reviews = S.reviews || [];
  const SHUTTLE_CUTOFF = C.shuttle?.changeCutoffDays ?? 2;
  const cleanExtras = (e) => ({ shuttle: cleanShuttle(e && e.shuttle) });
  const shuttleDesc = (sh) => sh ? [sh.arrival ? `arrival ${sh.arrival}` : "", sh.departure ? `departure ${sh.departure}` : ""].filter(Boolean).join(", ") : "none";
  const pc = C.payment.portone;
  const CHANGE_CUTOFF = C.changeCutoffDays ?? 7;

  /* ---------- helpers ---------- */
  // One operation at a time: stops a webhook and the browser from
  // confirming the same payment twice, and two guests taking the same night.
  let chain = Promise.resolve();
  const locked = (fn) => { const run = chain.then(fn, fn); chain = run.catch(() => {}); return run; };

  const str = (v, max = 200) => String(v ?? "").trim().slice(0, max);
  const todayIso = () => D.iso(D.today());
  const activeHolds = () => S.holds.filter((h) => h.status === "pending" && new Date(h.expiresAt) > now());

  function newCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let code;
    do code = "PJ-" + Array.from(crypto.randomBytes(6), (b) => chars[b % chars.length]).join("");
    while (S.bookings.some((b) => b.code === code) || S.holds.some((h) => h.code === code));
    return code;
  }

  /** Nights that can't be sold. `except` = a booking code or hold paymentId to ignore. */
  function blockedNights(prop, except = {}) {
    const set = new Set([...(C.properties[prop]?.blocked || []), ...(S.blocks[prop] || []), ...(S.external[prop]?.nights || [])]);
    for (const b of S.bookings) {
      if (b.property === prop && b.status === "confirmed" && b.code !== except.code)
        D.nights(b.checkIn, b.checkOut).forEach((n) => set.add(n));
    }
    for (const h of activeHolds()) {
      if (h.property === prop && h.paymentId !== except.paymentId && h.code !== except.code)
        D.nights(h.checkIn, h.checkOut).forEach((n) => set.add(n));
    }
    return set;
  }

  function findBooking(code, email) {
    const b = S.bookings.find((x) => x.code === str(code, 20).toUpperCase());
    if (!b || b.guest.email.toLowerCase() !== str(email).toLowerCase())
      throw new HttpError(404, "We couldn't find a reservation with that code and email.");
    return b;
  }

  const publicBooking = (b) => JSON.parse(JSON.stringify(b));

  /** Sends the booking emails in the background and notes the result in the booking's history. */
  function emit(event, b, extra = {}) {
    if (!notify) return;
    Promise.resolve()
      .then(() => notify(event, publicBooking(b), extra))
      .then((r) => { if (r && r.sent) { b.history.push({ at: now().toISOString(), what: r.sent }); db.save(); } })
      .catch((e) => {
        log.warn(`Email for ${b.code} (${event}) failed: ${e.message}`);
        b.history.push({ at: now().toISOString(), what: `Email not sent (${event}): ${e.message}` }); db.save();
      });
  }
  const guestCount = (g) => g.adults + g.children;
  function describeChange(b, checkIn, checkOut, extras) {
    const parts = [];
    if (checkIn !== b.checkIn || checkOut !== b.checkOut) parts.push(`Dates changed from ${D.range(b.checkIn, b.checkOut)} to ${D.range(checkIn, checkOut)}`);
    const was = (b.extras && b.extras.shuttle) || null, now_ = extras.shuttle || null;
    if (JSON.stringify(was) !== JSON.stringify(now_)) parts.push(`Shuttle: ${shuttleDesc(now_)}`);
    return parts.join(" · ") || "Updated";
  }

  function cleanGuests(g = {}, prop) {
    const n = (v) => Number.isInteger(v) && v >= 0 ? v : NaN;
    const guests = { adults: n(g.adults), children: n(g.children ?? 0), infants: n(g.infants ?? 0) };
    if (Object.values(guests).some(Number.isNaN) || guests.adults < 1) throw bad("At least one adult is required.");
    if (guestCount(guests) > C.properties[prop].maxGuests) throw bad(`Maximum ${C.properties[prop].maxGuests} guests.`);
    if (guests.infants > 2) throw bad("Maximum 2 infants.");
    return guests;
  }

  function cleanGuest(g = {}) {
    const guest = {
      firstName: str(g.firstName, 80), lastName: str(g.lastName, 80), email: str(g.email, 120).toLowerCase(),
      phone: str(g.phone, 40), country: str(g.country, 60), arrival: str(g.arrival, 40), requests: str(g.requests, 1000)
    };
    if (!guest.firstName || !guest.lastName) throw bad("Please enter your name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(guest.email)) throw bad("Please enter a valid email.");
    if (guest.phone.replace(/\D/g, "").length < 7) throw bad("Please enter a valid phone number.");
    return guest;
  }

  /** The exact request the browser hands to PortOne.requestPayment. */
  function portoneRequest(hold, guest) {
    const m = PAY_METHODS.find((x) => x.id === hold.method);
    const ch = pc.channels[m.channel];
    const req = {
      storeId: pc.storeId, channelKey: ch.channelKey, paymentId: hold.paymentId,
      orderName: hold.orderName, totalAmount: hold.amount, currency: hold.currency,
      payMethod: m.payMethod, locale: ch.locale,
      customer: {
        fullName: `${guest.firstName} ${guest.lastName}`, firstName: guest.firstName, lastName: guest.lastName,
        email: guest.email, phoneNumber: guest.phone.replace(/[^\d+]/g, "")
      },
      customData: { code: hold.code, kind: hold.kind }
    };
    if (m.payMethod === "EASY_PAY") req.easyPay = { easyPayProvider: m.easyPayProvider };
    return req;
  }

  function createHold({ kind, code, property, checkIn, checkOut, guests, guest, method, krw, orderName, extras }) {
    const m = PAY_METHODS.find((x) => x.id === method);
    const ch = m && pc.channels[m.channel];
    if (!m || !ch?.enabled) throw bad("That payment method isn't available.");
    if (!pc.storeId || !ch.channelKey) throw new HttpError(503, "Online payment isn't set up yet. Please contact us to book.");
    const { amount, currency } = chargeAmount(krw, m.channel);
    const hold = {
      paymentId: `${code}-${kind === "new" ? "B" : "C"}${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
      kind, code, property, checkIn, checkOut, guests, guest, extras, method, channel: m.channel,
      krw, amount, currency, orderName, status: "pending",
      createdAt: now().toISOString(),
      expiresAt: new Date(now().getTime() + (C.paymentHoldMinutes || 20) * 60000).toISOString()
    };
    S.holds.push(hold);
    // keep the file small: drop old finished/expired holds
    const cutoff = now().getTime() - 7 * 86400000;
    S.holds = S.holds.filter((h) => h.status === "pending" || new Date(h.createdAt).getTime() > cutoff);
    db.save();
    return hold;
  }

  /** Refund `krw` from a booking's charges, newest first. */
  async function refundKrw(b, krw, reason) {
    let remaining = krw;
    const charges = b.payment.charges;
    try {
      for (let i = charges.length - 1; i >= 0 && remaining > 0; i--) {
        const c = charges[i];
        const left = c.krw - c.refundedKrw;
        if (left <= 0) continue;
        const takeKrw = Math.min(left, remaining);
        const leftMinor = c.amount - c.refundedMinor;
        const minor = c.currency === "KRW" ? takeKrw : takeKrw === left ? leftMinor : Math.min(leftMinor, Math.round((takeKrw * c.amount) / c.krw));
        const res = await portone.cancelPayment({ paymentId: c.paymentId, amount: minor, reason, currentCancellableAmount: leftMinor });
        const status = res?.cancellation?.status;
        if (status === "FAILED") throw new HttpError(502, "The refund was declined by the payment provider. We'll process it manually.");
        c.refundedKrw += takeKrw; c.refundedMinor += minor;
        b.payment.refunded += takeKrw;
        b.payment.refunds.push({ paymentId: c.paymentId, krw: takeKrw, amount: minor, currency: c.currency, status, at: now().toISOString() });
        remaining -= takeKrw;
      }
    } finally {
      b.payment.status = b.payment.refunded <= 0 ? "paid" : b.payment.refunded >= b.payment.amount ? "refunded" : "partially_refunded";
      b.updatedAt = now().toISOString();
      db.save();
    }
  }

  /* ---------- public API ---------- */
  return {
    availability(prop, { code, email } = {}) {
      if (!C.properties[prop]) throw new HttpError(404, "Unknown house.");
      let except = {};
      if (code) { findBooking(code, email); except = { code: str(code, 20).toUpperCase() }; }
      return [...blockedNights(prop, except)].filter((n) => n >= todayIso()).sort();
    },

    prepareBooking(body) {
      return locked(() => {
        const prop = str(body.property, 5);
        if (!C.properties[prop]) throw bad("Unknown house.");
        const checkIn = str(body.checkIn, 10), checkOut = str(body.checkOut, 10);
        const err = validateStay(prop, checkIn, checkOut, null, blockedNights(prop));
        if (err) throw new HttpError(409, err);
        const guests = cleanGuests(body.guests, prop);
        const guest = cleanGuest(body.guest);
        const extras = cleanExtras(body.extras);
        const q = quote(prop, checkIn, checkOut, guestCount(guests), extras);
        const code = newCode();
        const hold = createHold({ kind: "new", code, property: prop, checkIn, checkOut, guests, guest, extras, method: str(body.method, 20), krw: q.total, orderName: `${C.properties[prop].name} · ${q.nights} nights` });
        hold.lang = body.lang === "ko" ? "ko" : "en";
        return { code, payment: portoneRequest(hold, guest), krw: q.total, expiresAt: hold.expiresAt };
      });
    },

    /** Verify a payment with PortOne and confirm the booking or date change. Idempotent. */
    completePayment(paymentId) {
      return locked(async () => {
        const hold = S.holds.find((h) => h.paymentId === str(paymentId, 80));
        if (!hold) throw new HttpError(404, "Payment not found.");
        if (hold.status === "done") return publicBooking(S.bookings.find((b) => b.code === hold.code));
        if (hold.status === "failed") throw new HttpError(402, "This payment did not go through. You have not been charged.");

        const p = await portone.getPayment({ paymentId: hold.paymentId });
        if (p.status !== "PAID") {
          if (["FAILED", "CANCELLED"].includes(p.status)) { hold.status = "failed"; db.save(); throw new HttpError(402, "The payment was cancelled or declined. You have not been charged."); }
          throw new HttpError(409, "The payment hasn't completed yet.");
        }
        const refundAll = async (why) => {
          await portone.cancelPayment({ paymentId: hold.paymentId, reason: why });
          hold.status = "failed"; hold.failure = why; db.save();
        };
        if (p.amount?.total !== hold.amount || p.currency !== hold.currency) {
          await refundAll("Amount mismatch");
          throw new HttpError(409, "The payment amount didn't match. It has been fully refunded.");
        }
        if (hold.kind === "change" && S.bookings.find((x) => x.code === hold.code)?.status !== "confirmed") {
          await refundAll("Booking no longer active");
          throw new HttpError(409, "This reservation is no longer active. Your payment has been fully refunded.");
        }
        // The hold may have expired while the guest was paying: re-check the dates.
        const except = hold.kind === "change" ? { code: hold.code, paymentId: hold.paymentId } : { paymentId: hold.paymentId };
        const err = validateStay(hold.property, hold.checkIn, hold.checkOut, null, blockedNights(hold.property, except));
        if (err) {
          await refundAll("Dates no longer available");
          throw new HttpError(409, "Sorry — those dates were just taken. Your payment has been fully refunded.");
        }

        const charge = { paymentId: hold.paymentId, kind: hold.kind, method: hold.method, currency: hold.currency, amount: hold.amount, krw: hold.krw, refundedKrw: 0, refundedMinor: 0, paidAt: p.paidAt || now().toISOString(), receiptUrl: p.receiptUrl || null };
        const at = now().toISOString();
        let b;
        if (hold.kind === "new") {
          const extras = hold.extras || { shuttle: null };
          const q = quote(hold.property, hold.checkIn, hold.checkOut, guestCount(hold.guests), extras);
          b = {
            code: hold.code, property: hold.property, checkIn: hold.checkIn, checkOut: hold.checkOut, nights: q.nights,
            guests: hold.guests, guest: hold.guest, extras, price: { rows: q.rows, total: q.total, vat: q.vat },
            payment: { status: "paid", provider: "portone", method: hold.method, amount: hold.krw, refunded: 0, transactionId: hold.paymentId, charges: [charge], refunds: [] },
            status: "confirmed", lang: hold.lang || "en", createdAt: at, updatedAt: at, history: [{ at, what: "Booked and paid" }]
          };
          S.bookings.push(b);
        } else {
          b = S.bookings.find((x) => x.code === hold.code);
          const extras = hold.extras || b.extras || { shuttle: null };
          const q = quote(b.property, hold.checkIn, hold.checkOut, guestCount(b.guests), extras);
          const what = describeChange(b, hold.checkIn, hold.checkOut, extras);
          Object.assign(b, { checkIn: hold.checkIn, checkOut: hold.checkOut, nights: q.nights, extras, price: { rows: q.rows, total: q.total, vat: q.vat }, updatedAt: at });
          b.payment.charges.push(charge);
          b.payment.amount += hold.krw;
          b.history.push({ at, what: `${what} · paid difference` });
        }
        hold.status = "done";
        db.save();
        emit(hold.kind === "new" ? "booked" : "changed", b, { paidKrw: hold.krw });
        return publicBooking(b);
      });
    },

    /** Guest closed the payment window or it was declined: free the dates.
        Checks PortOne first, so a payment that actually went through is confirmed instead. */
    releaseHold(paymentId) {
      return locked(async () => {
        const hold = S.holds.find((h) => h.paymentId === str(paymentId, 80));
        if (!hold || hold.status !== "pending") return { released: false };
        const p = await portone.getPayment({ paymentId: hold.paymentId });
        if (p.status === "PAID") return { released: false, paid: true };
        hold.status = "abandoned"; db.save();
        return { released: true };
      });
    },

    lookup({ code, email }) { return publicBooking(findBooking(code, email)); },

    /** Change dates and/or the shuttle. Anything left out stays as it is.
        Costs more → returns a payment for the difference; costs less → refunds it. */
    changeDates(body) {
      return locked(async () => {
        const b = findBooking(body.code, body.email);
        const daysOut = D.diffDays(todayIso(), b.checkIn);
        const checkIn = str(body.checkIn || b.checkIn, 10), checkOut = str(body.checkOut || b.checkOut, 10);
        const extras = body.extras ? { ...(b.extras || {}), ...cleanExtras(body.extras) } : (b.extras || { shuttle: null });
        const datesChanged = checkIn !== b.checkIn || checkOut !== b.checkOut;
        const shuttleChanged = JSON.stringify(extras.shuttle || null) !== JSON.stringify((b.extras && b.extras.shuttle) || null);
        if (b.status !== "confirmed" || daysOut < 0) throw new HttpError(409, "This reservation can't be changed online.");
        if (!datesChanged && !shuttleChanged) throw bad("Nothing to change.");
        if (datesChanged && daysOut < CHANGE_CUTOFF) throw new HttpError(409, `Date changes close ${CHANGE_CUTOFF} days before check-in.`);
        if (shuttleChanged && daysOut < SHUTTLE_CUTOFF) throw new HttpError(409, `The shuttle can be changed online until ${SHUTTLE_CUTOFF} days before check-in.`);
        if (datesChanged) {
          const err = validateStay(b.property, checkIn, checkOut, null, blockedNights(b.property, { code: b.code }));
          if (err) throw new HttpError(409, err);
        }
        const q = quote(b.property, checkIn, checkOut, guestCount(b.guests), extras);
        const net = b.payment.amount - b.payment.refunded;
        const delta = q.total - net;
        if (delta > 0) {
          const method = PAY_METHODS.some((m) => m.id === body.method) ? body.method : b.payment.method;
          const hold = createHold({ kind: "change", code: b.code, property: b.property, checkIn, checkOut, guests: b.guests, guest: b.guest, extras, method, krw: delta, orderName: datesChanged ? `Date change ${b.code}` : `Shuttle ${b.code}` });
          return { payment: portoneRequest(hold, b.guest), krw: delta };
        }
        const what = describeChange(b, checkIn, checkOut, extras);
        if (delta < 0) await refundKrw(b, -delta, datesChanged ? "Guest changed to a cheaper stay" : "Shuttle changed");
        const at = now().toISOString();
        Object.assign(b, { checkIn, checkOut, nights: q.nights, extras, price: { rows: q.rows, total: q.total, vat: q.vat }, updatedAt: at });
        b.history.push({ at, what: `${what}${delta < 0 ? ` · refunded ₩${(-delta).toLocaleString("en-US")}` : ""}` });
        db.save();
        emit("changed", b, { refundedKrw: Math.max(0, -delta) });
        return { booking: publicBooking(b), refundedKrw: Math.max(0, -delta) };
      });
    },

    /* ---------- reviews ---------- */
    publishedReviews() {
      return S.reviews.filter((r) => r.status === "published")
        .map(({ source, name, from, date, rating, text, lang }) => ({ source, name, from, date, rating, text, lang }));
    },
    myReview(body) {
      const b = findBooking(body.code, body.email);
      const r = S.reviews.find((x) => x.code === b.code);
      return r ? { rating: r.rating, text: r.text, name: r.name, from: r.from, status: r.status } : null;
    },
    /** A guest's review: once the stay has begun, one per booking (editable until it's published). */
    submitReview(body) {
      return locked(() => {
        const b = findBooking(body.code, body.email);
        if (b.status !== "confirmed" || b.checkIn > todayIso()) throw new HttpError(409, "You can leave a review once your stay has begun.");
        const rating = Number(body.rating);
        const text = str(body.text, 2000);
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw bad("Choose a star rating.");
        if (text.length < 10) throw bad("Please write a few words about your stay.");
        let r = S.reviews.find((x) => x.code === b.code);
        if (r && r.status === "published") throw new HttpError(409, "Your review is already published. Contact us to change it.");
        const at = now().toISOString();
        if (!r) { r = { id: crypto.randomBytes(6).toString("hex"), source: "website", code: b.code, createdAt: at }; S.reviews.push(r); }
        Object.assign(r, { rating, text, name: str(body.name, 60) || b.guest.firstName, from: str(body.from, 60), date: todayIso().slice(0, 7), lang: b.lang || "en", status: "pending", updatedAt: at });
        db.save();
        if (notify && notify.review) Promise.resolve().then(() => notify.review(publicBooking(b), { ...r })).catch((e) => log.warn(`Review email failed: ${e.message}`));
        return { rating: r.rating, text: r.text, name: r.name, from: r.from, status: r.status };
      });
    },
    hostReviews() { return S.reviews.slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))); },
    /** action: publish | hide | delete | add (a review copied from Airbnb or Google) */
    hostReview(body) {
      const action = str(body.action, 10);
      if (action === "add") {
        const rating = Number(body.rating), source = ["airbnb", "google", "website"].includes(body.source) ? body.source : null;
        if (!source) throw bad("Choose where the review is from.");
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw bad("Rating must be 1 to 5.");
        if (!str(body.text, 2000) || !str(body.name, 60)) throw bad("Name and review text are required.");
        S.reviews.push({ id: crypto.randomBytes(6).toString("hex"), source, name: str(body.name, 60), from: str(body.from, 60),
          date: /^\d{4}-\d{2}$/.test(str(body.date, 7)) ? str(body.date, 7) : todayIso().slice(0, 7), rating, text: str(body.text, 2000),
          lang: body.lang === "ko" ? "ko" : "en", status: "published", createdAt: now().toISOString() });
      } else {
        const i = S.reviews.findIndex((r) => r.id === str(body.id, 40));
        if (i < 0) throw new HttpError(404, "Review not found.");
        if (action === "delete") S.reviews.splice(i, 1);
        else if (action === "publish" || action === "hide") S.reviews[i].status = action === "publish" ? "published" : "hidden";
        else throw bad("Unknown action.");
      }
      db.save();
      return this.hostReviews();
    },

    updateDetails(body) {
      return locked(() => {
        const b = findBooking(body.code, body.email);
        const phone = str(body.phone, 40);
        if (phone.replace(/\D/g, "").length < 7) throw bad("Please enter a valid phone number.");
        Object.assign(b.guest, { phone, arrival: str(body.arrival, 40), requests: str(body.requests, 1000) });
        b.history.push({ at: now().toISOString(), what: "Guest details updated" });
        b.updatedAt = now().toISOString();
        db.save();
        return publicBooking(b);
      });
    },

    cancelByGuest(body) {
      return locked(async () => {
        const b = findBooking(body.code, body.email);
        if (b.status !== "confirmed" || b.checkOut < todayIso()) throw new HttpError(409, "This reservation can't be cancelled online.");
        const rf = refundFor(b, D.today());
        if (rf.amount > 0) await refundKrw(b, rf.amount, "Cancelled by guest");
        b.status = "cancelled"; b.cancelledAt = now().toISOString();
        b.history.push({ at: b.cancelledAt, what: `Cancelled by guest · refund ₩${rf.amount.toLocaleString("en-US")}` });
        db.save();
        emit("cancelled", b, { refundedKrw: rf.amount, by: "guest" });
        return { booking: publicBooking(b), refundedKrw: rf.amount };
      });
    },

    /** This site's own bookings and closed nights, for other calendars (Airbnb) to import.
        Nights imported from those calendars are left out so they don't echo back. */
    calendarEvents(prop) {
      if (!C.properties[prop]) throw new HttpError(404, "Unknown house.");
      const since = D.iso(D.addDays(D.today(), -30));
      const events = S.bookings
        .filter((b) => b.property === prop && b.status === "confirmed" && b.checkOut >= since)
        .map((b) => ({ uid: `${b.code}@poranjae`, start: b.checkIn, end: b.checkOut, summary: "Reserved (Poranjae website)" }));
      const closed = [...new Set([...(C.properties[prop].blocked || []), ...(S.blocks[prop] || [])])].filter((n) => n >= since);
      for (const r of nightsToRanges(closed, D)) events.push({ uid: `closed-${prop}-${r.start}@poranjae`, start: r.start, end: r.end, summary: "Closed" });
      return events.sort((a, b) => a.start.localeCompare(b.start));
    },

    properties() { return Object.keys(C.properties); },

    /* ---------- host ---------- */
    hostList() { return S.bookings.map(publicBooking); },
    hostBlocks() { return S.blocks; },
    hostSetBlocks(prop, nights) {
      if (!C.properties[prop]) throw bad("Unknown house.");
      if (!Array.isArray(nights) || nights.some((n) => !D.parse(n))) throw bad("Invalid dates.");
      S.blocks[prop] = [...new Set(nights)].sort();
      db.save();
      return S.blocks;
    },
    hostCancel(code) {
      return locked(async () => {
        const b = S.bookings.find((x) => x.code === code);
        if (!b) throw new HttpError(404, "Not found.");
        if (b.status !== "confirmed") throw new HttpError(409, "Already cancelled.");
        const due = b.payment.amount - b.payment.refunded;
        if (due > 0) await refundKrw(b, due, "Cancelled by host");
        b.status = "cancelled"; b.cancelledAt = now().toISOString();
        b.history.push({ at: b.cancelledAt, what: `Cancelled by host · refund ₩${due.toLocaleString("en-US")}` });
        db.save();
        emit("cancelled", b, { refundedKrw: due, by: "host" });
        return publicBooking(b);
      });
    }
  };
}
