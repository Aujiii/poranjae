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
  const { C, D, quote, validateStay, refundFor, PAY_METHODS, chargeAmount } = PJ;
  const S = db.data;
  S.external = S.external || {};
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

  function createHold({ kind, code, property, checkIn, checkOut, guests, guest, method, krw, orderName }) {
    const m = PAY_METHODS.find((x) => x.id === method);
    const ch = m && pc.channels[m.channel];
    if (!m || !ch?.enabled) throw bad("That payment method isn't available.");
    if (!pc.storeId || !ch.channelKey) throw new HttpError(503, "Online payment isn't set up yet. Please contact us to book.");
    const { amount, currency } = chargeAmount(krw, m.channel);
    const hold = {
      paymentId: `${code}-${kind === "new" ? "B" : "C"}${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
      kind, code, property, checkIn, checkOut, guests, guest, method, channel: m.channel,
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
        const q = quote(prop, checkIn, checkOut, guestCount(guests));
        const code = newCode();
        const hold = createHold({ kind: "new", code, property: prop, checkIn, checkOut, guests, guest, method: str(body.method, 20), krw: q.total, orderName: `${C.properties[prop].name} · ${q.nights} nights` });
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
          const q = quote(hold.property, hold.checkIn, hold.checkOut, guestCount(hold.guests));
          b = {
            code: hold.code, property: hold.property, checkIn: hold.checkIn, checkOut: hold.checkOut, nights: q.nights,
            guests: hold.guests, guest: hold.guest, price: { rows: q.rows, total: q.total, vat: q.vat },
            payment: { status: "paid", provider: "portone", method: hold.method, amount: hold.krw, refunded: 0, transactionId: hold.paymentId, charges: [charge], refunds: [] },
            status: "confirmed", lang: hold.lang || "en", createdAt: at, updatedAt: at, history: [{ at, what: "Booked and paid" }]
          };
          S.bookings.push(b);
        } else {
          b = S.bookings.find((x) => x.code === hold.code);
          const q = quote(b.property, hold.checkIn, hold.checkOut, guestCount(b.guests));
          const from = D.range(b.checkIn, b.checkOut);
          Object.assign(b, { checkIn: hold.checkIn, checkOut: hold.checkOut, nights: q.nights, price: { rows: q.rows, total: q.total, vat: q.vat }, updatedAt: at });
          b.payment.charges.push(charge);
          b.payment.amount += hold.krw;
          b.history.push({ at, what: `Dates changed from ${from} to ${D.range(b.checkIn, b.checkOut)} · paid difference` });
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

    changeDates(body) {
      return locked(async () => {
        const b = findBooking(body.code, body.email);
        const daysOut = D.diffDays(todayIso(), b.checkIn);
        if (b.status !== "confirmed" || daysOut < CHANGE_CUTOFF) throw new HttpError(409, `Date changes close ${CHANGE_CUTOFF} days before check-in.`);
        const checkIn = str(body.checkIn, 10), checkOut = str(body.checkOut, 10);
        const err = validateStay(b.property, checkIn, checkOut, null, blockedNights(b.property, { code: b.code }));
        if (err) throw new HttpError(409, err);
        const q = quote(b.property, checkIn, checkOut, guestCount(b.guests));
        const net = b.payment.amount - b.payment.refunded;
        const delta = q.total - net;
        if (delta > 0) {
          const method = PAY_METHODS.some((m) => m.id === body.method) ? body.method : b.payment.method;
          const hold = createHold({ kind: "change", code: b.code, property: b.property, checkIn, checkOut, guests: b.guests, guest: b.guest, method, krw: delta, orderName: `Date change ${b.code}` });
          return { payment: portoneRequest(hold, b.guest), krw: delta };
        }
        const from = D.range(b.checkIn, b.checkOut);
        if (delta < 0) await refundKrw(b, -delta, "Guest changed to a cheaper stay");
        const at = now().toISOString();
        Object.assign(b, { checkIn, checkOut, nights: q.nights, price: { rows: q.rows, total: q.total, vat: q.vat }, updatedAt: at });
        b.history.push({ at, what: `Dates changed from ${from} to ${D.range(checkIn, checkOut)}${delta < 0 ? ` · refunded ₩${(-delta).toLocaleString("en-US")}` : ""}` });
        db.save();
        emit("changed", b, { refundedKrw: Math.max(0, -delta) });
        return { booking: publicBooking(b), refundedKrw: Math.max(0, -delta) };
      });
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
