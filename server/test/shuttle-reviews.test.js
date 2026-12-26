import "../lib/tz.js";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { loadShared } from "../lib/shared.js";
import { memoryDb } from "../lib/db.js";
import { createService } from "../lib/service.js";
import { createMailer } from "../lib/mail.js";
import { parseIcs } from "../lib/ical.js";
import { fakePortOne } from "./fake-portone.js";

const PJ = loadShared();
const { D, C } = PJ;
Object.assign(C.payment.portone, { storeId: "store-test" });
for (const ch of Object.values(C.payment.portone.channels)) Object.assign(ch, { enabled: true, channelKey: "ck-test" });
const day = (n) => D.iso(D.addDays(D.today(), n));
const guest = { firstName: "Hana", lastName: "Lee", email: "hana@example.com", phone: "+82 10 1111 2222" };
const RIDE = C.shuttle.pricePerRide;

let pg, db, svc, mails;
beforeEach(() => {
  pg = fakePortOne(); db = memoryDb(); mails = [];
  const notify = createMailer({ PJ, send: async (m) => { mails.push(m); }, from: "Poranjae <poranjae1934@gmail.com>", hostEmail: "poranjae1934@gmail.com", publicUrl: "https://poranjae.example" });
  svc = createService({ PJ, db, portone: pg, notify, log: { warn() {} } });
});
const settle = () => new Promise((r) => setTimeout(r, 20));

async function book(extras, checkIn = day(30), checkOut = day(33)) {
  const prep = await svc.prepareBooking({ property: "34", checkIn, checkOut, guests: { adults: 2 }, guest, method: "card", extras });
  pg.pay(prep.payment.paymentId, { amount: prep.payment.totalAmount });
  return { prep, b: await svc.completePayment(prep.payment.paymentId) };
}

test("shuttle rides are priced per ride and saved on the booking", async () => {
  const base = PJ.quote("34", day(30), day(33), 2).total;
  const { prep, b } = await book({ shuttle: { arrival: "14:30", departure: "09:15", note: "Incheon T2" } });
  assert.equal(prep.krw, base + 2 * RIDE);
  assert.deepEqual(b.extras.shuttle, { arrival: "14:30", departure: "09:15", note: "Incheon T2" });
  assert.ok(b.price.rows.some((r) => r.type === "shuttle" && r.count === 2));
});

test("bad shuttle times are ignored, not charged", async () => {
  const base = PJ.quote("34", day(30), day(33), 2).total;
  const { prep, b } = await book({ shuttle: { arrival: "25:99", departure: "<b>" } });
  assert.equal(prep.krw, base);
  assert.equal(b.extras.shuttle, null);
});

test("adding a shuttle later asks for the difference; removing one refunds it", async () => {
  const { b } = await book(null);
  const add = await svc.changeDates({ code: b.code, email: guest.email, extras: { shuttle: { arrival: "15:00" } } });
  assert.equal(add.krw, RIDE);
  pg.pay(add.payment.paymentId, { amount: add.payment.totalAmount });
  const after = await svc.completePayment(add.payment.paymentId);
  assert.equal(after.extras.shuttle.arrival, "15:00");
  assert.equal(after.checkIn, b.checkIn);
  assert.ok(after.history.some((h) => /Shuttle: arrival 15:00 · paid difference/.test(h.what)));

  const rm = await svc.changeDates({ code: b.code, email: guest.email, extras: { shuttle: null } });
  assert.equal(rm.refundedKrw, RIDE);
  assert.equal(rm.booking.extras.shuttle, null);
  assert.equal(pg.cancels.at(-1).amount, RIDE);
});

test("changing dates keeps the shuttle; shuttle changes close 2 days out", async () => {
  const { b } = await book({ shuttle: { departure: "10:00" } });
  const r = await svc.changeDates({ code: b.code, email: guest.email, checkIn: day(31), checkOut: day(33) });
  assert.equal(r.booking.extras.shuttle.departure, "10:00");
  assert.ok(r.booking.price.rows.some((x) => x.type === "shuttle"));

  const soon = await book(null, day(1), day(3));
  await assert.rejects(svc.changeDates({ code: soon.b.code, email: guest.email, extras: { shuttle: { arrival: "12:00" } } }), /until 2 days before/);
  await assert.rejects(svc.changeDates({ code: b.code, email: guest.email }), /Nothing to change/);
});

test("emails show the shuttle, carry a calendar file and offer a way to write to us", async () => {
  const { b } = await book({ shuttle: { arrival: "14:30" } });
  await settle();
  const [g, h] = mails;
  assert.match(g.text, /Shuttle: Arrival pickup at 14:30/);
  assert.match(g.text, /Send us a message: poranjae1934@gmail.com/);
  assert.match(g.html, /mailto:poranjae1934@gmail.com\?subject=Reservation%20/);
  assert.match(h.text, /Shuttle: arrival pickup 14:30 on/);
  const ics = g.attachments[0];
  assert.match(ics.filename, /\.ics$/);
  const ev = parseIcs(ics.content);
  assert.equal(ev[0].start, b.checkIn);
  assert.equal(ev[0].end, b.checkOut);
  assert.match(ics.content, new RegExp(`UID:${b.code}@poranjae`));

  mails.length = 0;
  await svc.cancelByGuest({ code: b.code, email: guest.email });
  await settle();
  assert.match(mails[0].attachments[0].content, /METHOD:CANCEL/);
});

test("reviews: only once the stay has begun, pending until the host publishes", async () => {
  const future = await book(null);
  await assert.rejects(svc.submitReview({ code: future.b.code, email: guest.email, rating: 5, text: "Lovely lovely place" }), /once your stay has begun/);

  const now = await book(null, day(0), day(2));
  await assert.rejects(svc.submitReview({ code: now.b.code, email: guest.email, rating: 7, text: "Lovely lovely place" }), /star rating/);
  const r = await svc.submitReview({ code: now.b.code, email: guest.email, rating: 5, text: "A quiet, beautiful house.", name: "Hana", from: "Busan" });
  assert.equal(r.status, "pending");
  await settle();
  assert.ok(mails.some((m) => /New review to approve/.test(m.subject)));
  assert.deepEqual(svc.publishedReviews(), []);

  const id = svc.hostReviews()[0].id;
  svc.hostReview({ action: "publish", id });
  assert.equal(svc.publishedReviews()[0].text, "A quiet, beautiful house.");
  assert.equal(svc.publishedReviews()[0].code, undefined, "booking codes stay private");
  await assert.rejects(svc.submitReview({ code: now.b.code, email: guest.email, rating: 4, text: "Changing my mind here" }), /already published/);

  svc.hostReview({ action: "add", source: "airbnb", rating: 5, name: "Daniel", from: "Sydney", date: "2027-01", text: "Stunning." });
  assert.equal(svc.publishedReviews().length, 2);
  svc.hostReview({ action: "hide", id });
  assert.equal(svc.publishedReviews().length, 1);
});
