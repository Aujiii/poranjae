import "../lib/tz.js";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { loadShared } from "../lib/shared.js";
import { memoryDb } from "../lib/db.js";
import { createService } from "../lib/service.js";
import { createApp } from "../server.js";
import { parseIcs, nightsFromEvents, buildIcs } from "../lib/ical.js";
import { createCalendarSync } from "../lib/sync.js";
import { createMailer } from "../lib/mail.js";
import { fakePortOne } from "./fake-portone.js";

const PJ = loadShared();
const { D } = PJ;
Object.assign(PJ.C.payment.portone, { storeId: "store-test" });
for (const ch of Object.values(PJ.C.payment.portone.channels)) Object.assign(ch, { enabled: true, channelKey: "ck-test" });

const day = (n) => D.iso(D.addDays(D.today(), n));
const ymd = (iso) => iso.replace(/-/g, "");
const guest = { firstName: "Mina", lastName: "Park", email: "mina@example.com", phone: "+82 10 1234 5678" };

// Shaped like Airbnb's export: folded lines, all-day events, "Not available" blocks
const airbnbFeed = () => [
  "BEGIN:VCALENDAR", "PRODID;X-RICAL-TZSOURCE=TZINFO:-//Airbnb Inc//Hosting Calendar 1.0//EN", "CALSCALE:GREGORIAN", "VERSION:2.0",
  "BEGIN:VEVENT", `DTEND;VALUE=DATE:${ymd(day(43))}`, `DTSTART;VALUE=DATE:${ymd(day(40))}`, "UID:1418fb94e984-abc@airbnb.com",
  "DESCRIPTION:Reservation URL: https://www.airbnb.com/hosting/reservations/details/HMABC123\\nPhone Number (Last 4 Digi",
  " ts): 1234", "SUMMARY:Reserved", "END:VEVENT",
  "BEGIN:VEVENT", `DTEND;VALUE=DATE:${ymd(day(51))}`, `DTSTART;VALUE=DATE:${ymd(day(50))}`, "UID:7f3a-def@airbnb.com", "SUMMARY:Airbnb (Not available)", "END:VEVENT",
  "END:VCALENDAR", ""
].join("\r\n");

let pg, db, svc, mails;
const send = async (m) => { mails.push(m); };
beforeEach(() => {
  pg = fakePortOne(); db = memoryDb(); mails = [];
  const notify = createMailer({ PJ, send: (m) => send(m), from: "Poranjae <poranjae1934@gmail.com>", hostEmail: "poranjae1934@gmail.com", publicUrl: "https://poranjae.example" });
  svc = createService({ PJ, db, portone: pg, notify, log: { warn() {} } });
});
const settle = () => new Promise((r) => setTimeout(r, 20));

async function book(over = {}) {
  const prep = await svc.prepareBooking({ property: "34", checkIn: day(30), checkOut: day(33), guests: { adults: 2 }, guest, method: "card", ...over });
  pg.pay(prep.payment.paymentId, { amount: prep.payment.totalAmount });
  return svc.completePayment(prep.payment.paymentId);
}

test("reads Airbnb's calendar format, including folded lines", () => {
  const ev = parseIcs(airbnbFeed());
  assert.equal(ev.length, 2);
  assert.equal(ev[0].summary, "Reserved");
  assert.equal(ev[0].start, day(40));
  assert.deepEqual(nightsFromEvents(ev, D), [day(40), day(41), day(42), day(50)]);
});

test("Airbnb nights close the same nights here; a failed fetch keeps them closed", async () => {
  let feed = airbnbFeed(), fail = false;
  const fetch = async () => fail ? { ok: false, status: 500, text: async () => "" } : { ok: true, status: 200, text: async () => feed };
  const sync = createCalendarSync({ feeds: { "34": "https://airbnb.example/x.ics" }, db, D, fetch, log: { warn() {} } });
  await sync.syncOnce();
  assert.ok(svc.availability("34").includes(day(41)));
  assert.equal(sync.status()["34"].nights, 4);
  await assert.rejects(svc.prepareBooking({ property: "34", checkIn: day(39), checkOut: day(42), guests: { adults: 2 }, guest, method: "card" }), (e) => e.status === 409);

  fail = true;
  await sync.syncOnce();
  assert.equal(sync.status()["34"].ok, false);
  assert.ok(svc.availability("34").includes(day(41)), "nights stay closed when Airbnb can't be reached");

  fail = false; feed = buildIcs({ name: "empty", events: [] });
  await sync.syncOnce();
  assert.ok(!svc.availability("34").includes(day(41)), "a cancelled Airbnb booking reopens the nights");
});

test("a guest paying while Airbnb takes the same nights is refunded", async () => {
  const prep = await svc.prepareBooking({ property: "34", checkIn: day(40), checkOut: day(42), guests: { adults: 2 }, guest, method: "card" });
  pg.pay(prep.payment.paymentId, { amount: prep.payment.totalAmount });
  const sync = createCalendarSync({ feeds: { "34": "x" }, db, D, fetch: async () => ({ ok: true, text: async () => airbnbFeed() }), log: { warn() {} } });
  await sync.syncOnce();
  await assert.rejects(svc.completePayment(prep.payment.paymentId), /just taken/);
  assert.equal(pg.cancels.length, 1);
});

test("calendar link for Airbnb: needs the key, lists bookings and closed nights, not Airbnb's own", async () => {
  await book();
  svc.hostSetBlocks("34", [day(60), day(61), day(65)]);
  db.data.external["34"] = { nights: [day(40)], ok: true };
  const app = createApp({ service: svc, hostToken: "t", verifyWebhook: async () => ({}), calendarKey: "k3y" });
  const srv = http.createServer(app).listen(0);
  try {
    const base = `http://127.0.0.1:${srv.address().port}`;
    assert.equal((await fetch(base + "/calendar/poranjae-34.ics")).status, 404);
    assert.equal((await fetch(base + "/calendar/poranjae-34.ics?key=wrong")).status, 404);
    const res = await fetch(base + "/calendar/poranjae-34.ics?key=k3y");
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /text\/calendar/);
    const ev = parseIcs(await res.text());
    assert.deepEqual(ev.map((e) => [e.start, e.end]), [[day(30), day(33)], [day(60), day(62)], [day(65), day(66)]]);
    assert.ok(!ev.some((e) => e.start === day(40)));
    assert.ok(!JSON.stringify(ev).includes("Mina"), "no guest names in the shared calendar");

    const host = await (await fetch(base + "/api/host/bookings", { headers: { Authorization: "Bearer t" } })).json();
    assert.equal(host.calendar.exportUrls["34"], `${base}/calendar/poranjae-34.ics?key=k3y`);
  } finally { srv.close(); }
});

test("booking sends a confirmation to the guest (in their language) and a notice to the host", async () => {
  const b = await book({ lang: "ko", guest: { ...guest, firstName: "민아", lastName: "박" } });
  await settle();
  assert.equal(mails.length, 2);
  const [g, h] = mails;
  assert.equal(g.to, "mina@example.com");
  assert.equal(g.replyTo, "poranjae1934@gmail.com");
  assert.match(g.subject, /포란재 34 예약이 확정되었습니다/);
  assert.match(g.text, /박민아님/);
  assert.match(g.text, new RegExp(b.code));
  assert.match(g.text, /manage\.html\?code=/);
  assert.match(g.html, /maps\.app\.goo\.gl/);
  assert.equal(h.to, "poranjae1934@gmail.com");
  assert.equal(h.replyTo, "mina@example.com");
  assert.match(h.subject, /^New booking/);
  assert.match(h.text, /Language: Korean/);
  const saved = db.data.bookings[0];
  assert.equal(saved.lang, "ko");
  assert.ok(saved.history.some((x) => /Email sent \(guest and host\)/.test(x.what)));
});

test("cancellation emails show the refund; English by default", async () => {
  const b = await book();
  await settle(); mails.length = 0;
  const r = await svc.cancelByGuest({ code: b.code, email: guest.email });
  await settle();
  assert.equal(mails[0].subject, `Your reservation ${b.code} has been cancelled`);
  assert.match(mails[0].text, new RegExp(`Refund: ₩${r.refundedKrw.toLocaleString("en-US")}`));
  assert.match(mails[1].subject, /^Cancelled by guest/);
});

test("guest-typed text is escaped in the HTML email", async () => {
  await book({ guest: { ...guest, firstName: "<img src=x onerror=alert(1)>" } });
  await settle();
  assert.ok(!mails[0].html.includes("<img src=x"));
});

test("an email failure never breaks the booking; it is noted for the host", async () => {
  const failing = createService({ PJ, db, portone: pg, notify: async () => { throw new Error("SMTP down"); }, log: { warn() {} } });
  const prep = await failing.prepareBooking({ property: "34", checkIn: day(70), checkOut: day(72), guests: { adults: 1 }, guest, method: "card" });
  pg.pay(prep.payment.paymentId, { amount: prep.payment.totalAmount });
  const b = await failing.completePayment(prep.payment.paymentId);
  assert.equal(b.status, "confirmed");
  await settle();
  assert.ok(db.data.bookings.find((x) => x.code === b.code).history.some((x) => /Email not sent \(booked\): SMTP down/.test(x.what)));
});
