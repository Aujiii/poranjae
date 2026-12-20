import "./lib/tz.js";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import { loadShared, SITE_ROOT } from "./lib/shared.js";
import { fileDb } from "./lib/db.js";
import { createService, HttpError } from "./lib/service.js";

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
export function createApp({ service, hostToken, verifyWebhook, root = SITE_ROOT, log = console }) {
  const routes = {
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
    "GET /api/host/bookings": () => ({ bookings: service.hostList(), blocks: service.hostBlocks() }),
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

      if (url.pathname.startsWith("/api/")) {
        const fn = routes[`${req.method} ${url.pathname}`];
        if (!fn) return send(res, 404, { error: "Not found" });
        if (url.pathname.startsWith("/api/host/")) {
          const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
          if (!hostToken || !safeEqual(token, hostToken)) return send(res, 401, { error: "Incorrect passcode." });
        }
        const body = req.method === "POST" ? JSON.parse((await readBody(req)) || "{}") : {};
        return send(res, 200, await fn(url.searchParams, body));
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
  const { PaymentClient, Webhook } = await import("@portone/server-sdk");
  const need = ["PORTONE_API_SECRET", "PORTONE_WEBHOOK_SECRET", "HOST_TOKEN"];
  const missing = need.filter((k) => !process.env[k]);
  if (missing.length) { console.error("Missing environment variables:", missing.join(", ")); process.exit(1); }

  const PJ = loadShared();
  if (PJ.C.payment.provider !== "portone") console.warn('Note: js/config.js payment.provider is not "portone" — the site will still use demo payments.');
  const db = fileDb(process.env.DATA_FILE || path.join(SITE_ROOT, "server/data/bookings.json"));
  const service = createService({ PJ, db, portone: PaymentClient({ secret: process.env.PORTONE_API_SECRET }) });
  const app = createApp({
    service,
    hostToken: process.env.HOST_TOKEN,
    verifyWebhook: (raw, headers) => Webhook.verify(process.env.PORTONE_WEBHOOK_SECRET, raw, headers)
  });
  const port = Number(process.env.PORT || 8000);
  http.createServer(app).listen(port, () => console.log(`Poranjae running on http://localhost:${port}`));
}
