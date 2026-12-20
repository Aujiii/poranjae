import "../lib/tz.js";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { loadShared } from "../lib/shared.js";
import { memoryDb } from "../lib/db.js";
import { createService } from "../lib/service.js";
import { createApp } from "../server.js";
import { fakePortOne } from "./fake-portone.js";

const PJ = loadShared();
const { D, quote } = PJ;
Object.assign(PJ.C.payment.portone, { storeId: "store-test" });
for (const ch of Object.values(PJ.C.payment.portone.channels)) Object.assign(ch, { enabled: true, channelKey: "ck-test" });

const day = (n) => D.iso(D.addDays(D.today(), n));
const guest = { firstName: "Mina", lastName: "Park", email: "Mina@Example.com", phone: "+82 10 1234 5678" };
const req = (over = {}) => ({ property: "34", checkIn: day(30), checkOut: day(33), guests: { adults: 2 }, guest, method: "card", ...over });

let pg, db, svc, clock;
beforeEach(() => {
  pg = fakePortOne(); db = memoryDb(); clock = { t: Date.now() };
  svc = createService({ PJ, db, portone: pg, now: () => new Date(clock.t) });
});

async function book(over) {
  const prep = await svc.prepareBooking(req(over));
  pg.pay(prep.payment.paymentId, { amount: prep.payment.totalAmount, currency: prep.payment.currency });
  return { prep, booking: await svc.completePayment(prep.payment.paymentId) };
}

test("server sets the price; booking confirmed only after PortOne says PAID", async () => {
  const prep = await svc.prepareBooking(req());
  const expected = quote("34", day(30), day(33), 2).total;
  assert.equal(prep.payment.totalAmount, expected);
  assert.equal(prep.payment.currency, "KRW");
  assert.equal(prep.payment.payMethod, "CARD");
  assert.equal(prep.payment.storeId, "store-test");
  await assert.rejects(svc.completePayment(prep.payment.paymentId), /hasn't completed/);
  pg.pay(prep.payment.paymentId, { amount: expected });
  const b = await svc.completePayment(prep.payment.paymentId);
  assert.equal(b.status, "confirmed");
  assert.equal(b.payment.amount, expected);
  assert.equal(b.guest.email, "mina@example.com");
  // idempotent: browser + webhook both confirming
  const again = await svc.completePayment(prep.payment.paymentId);
  assert.equal(again.code, b.code);
  assert.equal(db.data.bookings.length, 1);
});

test("easy-pay methods send the provider to PortOne", async () => {
  const prep = await svc.prepareBooking(req({ method: "kakaopay" }));
  assert.equal(prep.payment.payMethod, "EASY_PAY");
  assert.deepEqual(prep.payment.easyPay, { easyPayProvider: "KAKAOPAY" });
});

test("tampered amount is refunded in full and no booking is made", async () => {
  const prep = await svc.prepareBooking(req());
  pg.pay(prep.payment.paymentId, { amount: 1000 });
  await assert.rejects(svc.completePayment(prep.payment.paymentId), /didn't match/);
  assert.equal(db.data.bookings.length, 0);
  assert.equal(pg.cancels.length, 1);
});

test("dates are held during checkout; a late payer after expiry is refunded if taken", async () => {
  const first = await svc.prepareBooking(req());
  await assert.rejects(svc.prepareBooking(req({ guest: { ...guest, email: "b@example.com" } })), /already booked/);
  clock.t += 21 * 60000; // hold expires
  const { booking } = await book({ guest: { ...guest, email: "b@example.com" } });
  assert.equal(booking.status, "confirmed");
  pg.pay(first.payment.paymentId, { amount: first.payment.totalAmount });
  await assert.rejects(svc.completePayment(first.payment.paymentId), /just taken/);
  assert.equal(pg.cancels.at(-1).paymentId, first.payment.paymentId);
  assert.equal(db.data.bookings.length, 1);
});

test("closing the payment window frees the dates; a payment that went through is never released", async () => {
  const a = await svc.prepareBooking(req());
  assert.deepEqual(await svc.releaseHold(a.payment.paymentId), { released: true });
  const b = await svc.prepareBooking(req()); // same guest retries: not blocked by their own hold
  pg.pay(b.payment.paymentId, { amount: b.payment.totalAmount });
  assert.deepEqual(await svc.releaseHold(b.payment.paymentId), { released: false, paid: true });
  const booking = await svc.completePayment(b.payment.paymentId);
  assert.equal(booking.status, "confirmed");
});

test("guest cancellation follows the policy (server decides the refund)", async () => {
  const far = await book({ checkIn: day(20), checkOut: day(22) });
  const r1 = await svc.cancelByGuest({ code: far.booking.code, email: "mina@example.com" });
  assert.equal(r1.refundedKrw, far.booking.payment.amount);
  assert.equal(r1.booking.payment.status, "refunded");

  const near = await book({ checkIn: day(10), checkOut: day(12) });
  const r2 = await svc.cancelByGuest({ code: near.booking.code, email: "mina@example.com" });
  assert.equal(r2.refundedKrw, Math.round(near.booking.payment.amount * 0.5));
  assert.equal(r2.booking.payment.status, "partially_refunded");

  await assert.rejects(svc.cancelByGuest({ code: near.booking.code, email: "wrong@example.com" }), /couldn't find/);
});

test("cheaper date change refunds the difference; pricier one takes a second payment", async () => {
  const { booking } = await book({ checkIn: day(40), checkOut: day(44) });
  const shorter = await svc.changeDates({ code: booking.code, email: guest.email, checkIn: day(40), checkOut: day(42) });
  const newTotal = quote("34", day(40), day(42), 2).total;
  assert.equal(shorter.refundedKrw, booking.payment.amount - newTotal);
  assert.equal(shorter.booking.checkOut, day(42));

  const longer = await svc.changeDates({ code: booking.code, email: guest.email, checkIn: day(40), checkOut: day(46) });
  assert.ok(longer.payment, "needs a payment");
  assert.equal(longer.krw, quote("34", day(40), day(46), 2).total - newTotal);
  pg.pay(longer.payment.paymentId, { amount: longer.payment.totalAmount });
  const done = await svc.completePayment(longer.payment.paymentId);
  assert.equal(done.checkOut, day(46));
  assert.equal(done.payment.amount - done.payment.refunded, quote("34", day(40), day(46), 2).total);
  // cancel now refunds across both charges
  const c = await svc.cancelByGuest({ code: booking.code, email: guest.email });
  assert.equal(c.refundedKrw, quote("34", day(40), day(46), 2).total);
  assert.equal(c.booking.payment.status, "refunded");
});

test("PayPal charges in USD cents and refunds proportionally", async () => {
  const { prep, booking } = await book({ method: "paypal", checkIn: day(20), checkOut: day(22) });
  const krw = booking.payment.amount;
  assert.equal(prep.payment.currency, "USD");
  assert.equal(prep.payment.totalAmount, Math.ceil((krw / 1400) * 100));
  await svc.hostCancel(booking.code);
  const p = pg.payments.get(prep.payment.paymentId);
  assert.equal(p.amount.cancelled, p.amount.total);
});

test("refuses when PortOne isn't configured", async () => {
  const saved = PJ.C.payment.portone.storeId;
  PJ.C.payment.portone.storeId = "";
  try { await assert.rejects(svc.prepareBooking(req()), /isn't set up/); }
  finally { PJ.C.payment.portone.storeId = saved; }
});

test("HTTP: host routes need the token, webhook needs a valid signature, server files are hidden", async () => {
  let verified = null;
  const app = createApp({
    service: svc, hostToken: "secret-token", log: { warn() {}, error() {} },
    verifyWebhook: async (raw) => { const j = JSON.parse(raw); if (j.sig !== "ok") throw new Error("bad"); return (verified = j.hook); }
  });
  const srv = http.createServer(app).listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    assert.equal((await fetch(base + "/api/host/bookings")).status, 401);
    assert.equal((await fetch(base + "/api/host/bookings", { headers: { Authorization: "Bearer secret-token" } })).status, 200);
    assert.equal((await fetch(base + "/server/lib/service.js")).status, 404);
    assert.equal((await fetch(base + "/server/data/bookings.json")).status, 404);
    assert.equal((await fetch(base + "/index.html")).status, 200);

    const prep = await svc.prepareBooking(req());
    pg.pay(prep.payment.paymentId, { amount: prep.payment.totalAmount });
    const hook = { type: "Transaction.Paid", data: { paymentId: prep.payment.paymentId } };
    assert.equal((await fetch(base + "/api/portone/webhook", { method: "POST", body: JSON.stringify({ sig: "no", hook }) })).status, 400);
    assert.equal(db.data.bookings.length, 0);
    assert.equal((await fetch(base + "/api/portone/webhook", { method: "POST", body: JSON.stringify({ sig: "ok", hook }) })).status, 200);
    assert.equal(db.data.bookings.length, 1, "webhook confirmed the booking even if the browser never came back");
  } finally { srv.close(); }
});
