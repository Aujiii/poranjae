import "./lib/tz.js";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import { loadShared, SITE_ROOT } from "./lib/shared.js";
import { fileDb } from "./lib/db.js";
import { createService, HttpError } from "./lib/service.js";
import { buildIcs } from "./lib/ical.js";
import { createCalendarSync } from "./lib/sync.js";
import { createMailer } from "./lib/mail.js";

const MIME = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".json": "application/json",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".ico": "image/x-icon" };

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > limit) { reject(new HttpError(413, "Too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

const send = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
};

function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/**
 * @param service   from createService()
 * @param hostToken secret the host types into host.html
 * @param verifyWebhook async (rawBody, headers) => webhook  (PortOne signature check)
 */
export function createApp({ service, hostToken, verifyWebhook, calendarKey = "", calendarSync = null, publicUrl = "", root = SITE_ROOT, log = console }) {
  const baseUrl = (req) => (publicUrl || `${req.headers["x-forwarded-proto"] || "http"}://${req.headers.host}`).replace(/\/$/, "");
  const calendarUrl = (req, prop) => `${baseUrl(req)}/calendar/poranjae-${prop}.ics?key=${encodeURIComponent(calendarKey)}`;
  const routes = {
    "GET /api/health": () => ({ ok: true }),
    "GET /api/availability": (q) => ({ nights: service.availability(q.get("property"), { code: q.get("code"), email: q.get("email") }) }),
    "POST /api/bookings/prepare": (_, b) => service.prepareBooking(b),
    "POST /api/payments/complete": (_, b) => service.completePayment(b.paymentId).then((booking) => ({ booking })),
    "POST /api/payments/release": async (_, b) => {
      const r = await service.releaseHold(b.paymentId);
      return r.paid ? { booking: await service.completePayment(b.paymentId) } : r;
    },
    "POST /api/bookings/lookup": (_, b) => ({ booking: service.lookup(b) }),
    "POST /api/bookings/change": (_, b) => service.changeDates(b),
    "POST /api/bookings/details": (_, b) => service.updateDetails(b).then((booking) => ({ booking })),
    "POST /api/bookings/cancel": (_, b) => service.cancelByGuest(b),
    "GET /api/reviews": () => ({ reviews: service.publishedReviews() }),
    "POST /api/reviews/mine": (_, b) => ({ review: service.myReview(b) }),
    "POST /api/reviews": (_, b) => service.submitReview(b).then((review) => ({ review })),
    "GET /api/host/reviews": () => ({ reviews: service.hostReviews() }),
    "POST /api/host/reviews": (_, b) => ({ reviews: service.hostReview(b) }),
    "GET /api/host/bookings": (q, b, req) => ({
      bookings: service.hostList(), blocks: service.hostBlocks(),
      calendar: {
        sync: calendarSync ? calendarSync.status() : {},
        exportUrls: calendarKey ? Object.fromEntries(service.properties().map((p) => [p, calendarUrl(req, p)])) : {}
      }
    }),
    "POST /api/host/sync": async () => { if (calendarSync) await calendarSync.syncOnce(); return { sync: calendarSync ? calendarSync.status() : {} }; },
    "POST /api/host/blocks": (_, b) => ({ blocks: service.hostSetBlocks(b.property, b.nights) }),
    "POST /api/host/cancel": (_, b) => service.hostCancel(b.code).then((booking) => ({ booking }))
  };

  return async function handler(req, res) {
    const url = new URL(req.url, "http://x");
    try {
      // PortOne webhook: needs the raw body for the signature check
      if (req.method === "POST" && url.pathname === "/api/portone/webhook") {
        const raw = await readBody(req);
        let hook;
        try { hook = await verifyWebhook(raw, req.headers); } catch { return send(res, 400, { error: "Invalid signature" }); }
        if (hook.type === "Transaction.Paid") {
          await service.completePayment(hook.data.paymentId).catch((e) => log.warn("webhook complete:", e.message));
        }
        return send(res, 200, { ok: true });
      }

      // This site's calendar, for Airbnb to import (secret key in the link)
      const cal = /^\/calendar\/poranjae-(\w+)\.ics$/.exec(url.pathname);
      if (req.method === "GET" && cal) {
        if (!calendarKey || !safeEqual(url.searchParams.get("key") || "", calendarKey)) { res.writeHead(404, { "Content-Type": "text/plain" }); return res.end("Not found"); }
        const body = buildIcs({ name: `Poranjae ${cal[1]}`, events: service.calendarEvents(cal[1]) });
        res.writeHead(200, { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "no-store" });
        return res.end(body);
      }

      if (url.pathname.startsWith("/api/")) {
        const fn = routes[`${req.method} ${url.pathname}`];
        if (!fn) return send(res, 404, { error: "Not found" });
        if (url.pathname.startsWith("/api/host/")) {
          const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
          if (!hostToken || !safeEqual(token, hostToken)) return send(res, 401, { error: "Incorrect passcode." });
        }
        const body = req.method === "POST" ? JSON.parse((await readBody(req)) || "{}") : {};
        return send(res, 200, await fn(url.searchParams, body, req));
      }

      // static site (never serve the server folder or dotfiles)
      let rel = decodeURIComponent(url.pathname);
      if (rel.endsWith("/")) rel += "index.html";
      const file = path.normalize(path.join(root, rel));
      if (!file.startsWith(root + path.sep) || /[\\/](server|node_modules|\.[^\\/]*)([\\/]|$)/.test(file.slice(root.length)) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        res.writeHead(404, { "Content-Type": "text/plain" }); return res.end("Not found");
      }
      res.writeHead(200, { "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream" });
      fs.createReadStream(file).pipe(res);
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      if (e instanceof SyntaxError) return send(res, 400, { error: "Invalid request." });
      log.error(e);
      send(res, 502, { error: "Something went wrong on our side. Please try again, or contact us if you were charged." });
    }
  };
}

/* ---------- start (node server.js) ---------- */
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env;
  if (!env.HOST_TOKEN) { console.error("Missing environment variable: HOST_TOKEN (the host dashboard passcode)"); process.exit(1); }

  const PJ = loadShared();
  if (PJ.C.payment.provider !== "portone") console.warn('Note: js/config.js payment.provider is not "portone" — the site will still use demo bookings.');
  const db = fileDb(env.DATA_FILE || path.join(SITE_ROOT, "server/data/bookings.json"));

  // Payments: until the PortOne contracts are in place the server still runs
  // (availability, Airbnb sync, host dashboard); paying shows "contact us".
  let portone, verifyWebhook;
  if (env.PORTONE_API_SECRET && env.PORTONE_WEBHOOK_SECRET) {
    const { PaymentClient, Webhook } = await import("@portone/server-sdk");
    portone = PaymentClient({ secret: env.PORTONE_API_SECRET });
    verifyWebhook = (raw, headers) => Webhook.verify(env.PORTONE_WEBHOOK_SECRET, raw, headers);
  } else {
    console.warn("PortOne secrets not set: online payment is switched off.");
    const off = async () => { throw new HttpError(503, "Online payment isn't set up yet. Please contact us to book."); };
    portone = { getPayment: off, cancelPayment: off };
    verifyWebhook = async () => { throw new Error("PortOne not configured"); };
  }

  // Emails through Gmail (an app password, never the account password)
  let notify = null;
  if (env.MAIL_USER && env.MAIL_APP_PASSWORD) {
    const nodemailer = (await import("nodemailer")).default;
    const transport = nodemailer.createTransport({ service: "gmail", auth: { user: env.MAIL_USER, pass: env.MAIL_APP_PASSWORD } });
    notify = createMailer({
      PJ, send: (msg) => transport.sendMail(msg),
      from: `Poranjae <${env.MAIL_USER}>`, hostEmail: env.HOST_EMAIL || env.MAIL_USER, publicUrl: env.PUBLIC_URL || ""
    });
  } else console.warn("MAIL_USER / MAIL_APP_PASSWORD not set: booking emails are switched off.");

  const service = createService({ PJ, db, portone, notify });

  // Other calendars to import: AIRBNB_ICAL_34=https://www.airbnb.co.kr/calendar/ical/....ics
  const feeds = Object.fromEntries(Object.entries(env).filter(([k, v]) => /^AIRBNB_ICAL_\w+$/.test(k) && v).map(([k, v]) => [k.slice(12), v]));
  const calendarSync = createCalendarSync({ feeds, db, D: PJ.D, intervalMs: Number(env.SYNC_MINUTES || 15) * 60000 });
  calendarSync.start();
  if (!env.CALENDAR_KEY) console.warn("CALENDAR_KEY not set: the calendar link for Airbnb is switched off.");

  const app = createApp({ service, hostToken: env.HOST_TOKEN, verifyWebhook, calendarKey: env.CALENDAR_KEY || "", calendarSync, publicUrl: env.PUBLIC_URL || "" });
  const port = Number(env.PORT || 8000);
  http.createServer(app).listen(port, () => console.log(`Poranjae running on http://localhost:${port}`));
}
