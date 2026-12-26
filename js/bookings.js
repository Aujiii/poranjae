/* ==========================================================
   Bookings service — the only thing pages talk to.

   demo mode    : everything happens in this browser, nothing is charged.
   portone mode : the server (/server) prices the stay, holds the dates,
                  verifies every payment with PortOne and issues refunds.
                  The browser only opens PortOne's payment window.
   ========================================================== */
(function () {
  const { C, D, Store, quote, validateStay, refundFor, PAY_METHODS, cleanShuttle } = window.PJ;
  const REMOTE = C.payment.provider === "portone";
  const PENDING = "poranjae.portonePending";
  const LAST = "poranjae.lastBooking";
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  /* ---------------- server calls ---------------- */
  async function api(method, path, body, token) {
    const r = await fetch(path, {
      method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
      body: body ? JSON.stringify(body) : undefined
    }).catch(() => { throw new Error("Can't reach the booking server. Check your connection and try again."); });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(data.error || "Something went wrong. Please try again."); e.status = r.status; throw e; }
    return data;
  }

  /* ---------------- PortOne window ---------------- */
  function loadPortOne() {
    if (window.PortOne) return Promise.resolve();
    return new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = "https://cdn.portone.io/v2/browser-sdk.js";
      s.onload = res; s.onerror = () => rej(new Error("Couldn't open the payment window. Please check your connection."));
      document.head.append(s);
    });
  }

  /** Opens PortOne; on desktop returns here, on mobile the page redirects away and comes back with ?paymentId=… */
  async function payWithPortOne(payment, returnUrl, context) {
    await loadPortOne();
    sessionStorage.setItem(PENDING, JSON.stringify({ paymentId: payment.paymentId, context }));
    const resp = await window.PortOne.requestPayment({ ...payment, redirectUrl: returnUrl });
    if (!resp) return new Promise(() => {}); // redirecting
    if (resp.code !== undefined) {
      const r = await release(payment.paymentId);
      if (r.booking) return r.booking; // it went through after all
      throw new Error(resp.message ? `Payment not completed: ${resp.message}` : "Payment was cancelled. You have not been charged.");
    }
    return complete(payment.paymentId);
  }

  /** Free the dates held for an abandoned/declined payment (server double-checks with PortOne). */
  async function release(paymentId) {
    sessionStorage.removeItem(PENDING);
    try { return await api("POST", "/api/payments/release", { paymentId }); } catch { return {}; }
  }

  async function complete(paymentId) {
    const { booking } = await api("POST", "/api/payments/complete", { paymentId });
    sessionStorage.removeItem(PENDING);
    return booking;
  }

  const returnUrl = (extra) => {
    const u = new URL(location.href);
    ["paymentId", "code", "message", "pgCode", "pgMessage", "transactionType", "txId", "pay"].forEach((k) => u.searchParams.delete(k));
    Object.entries(extra || {}).forEach(([k, v]) => u.searchParams.set(k, v));
    return u.toString();
  };

  /* ---------------- local (demo) helpers ---------------- */
  const demoTx = () => "DEMO-" + Date.now().toString(36).toUpperCase();
  const stamp = (b, what) => { b.history = b.history || []; b.history.push({ at: new Date().toISOString(), what }); };

  /* ---------------- public API ---------------- */
  const Bookings = {
    remote: REMOTE,
    methods: () => window.PJ.payMethodsEnabled(),

    /** Load taken nights from the server so calendars are accurate on every device. */
    async loadAvailability(prop, mine) {
      if (!REMOTE) return;
      const q = new URLSearchParams({ property: prop, ...(mine ? { code: mine.code, email: mine.email } : {}) });
      const { nights } = await api("GET", "/api/availability?" + q);
      Store.setRemoteNights(prop, nights);
    },

    /** draft: { prop, checkIn, checkOut, guests, guest, method } → confirmed booking */
    async create(draft) {
      if (REMOTE) {
        const { payment } = await api("POST", "/api/bookings/prepare", {
          property: draft.prop, checkIn: draft.checkIn, checkOut: draft.checkOut,
          guests: draft.guests, guest: draft.guest, method: draft.method, lang: window.PJ.lang, extras: draft.extras
        });
        const booking = await payWithPortOne(payment, returnUrl({ pay: "portone" }), { page: "booking" });
        Bookings.remember(booking);
        return booking;
      }
      const err = validateStay(draft.prop, draft.checkIn, draft.checkOut);
      if (err) throw new Error(err);
      await wait(1600);
      const ex = { shuttle: cleanShuttle(draft.extras && draft.extras.shuttle) };
      const q = quote(draft.prop, draft.checkIn, draft.checkOut, draft.guests.adults + draft.guests.children, ex);
      const at = new Date().toISOString();
      const b = {
        code: Store.newCode(), property: draft.prop, checkIn: draft.checkIn, checkOut: draft.checkOut, nights: q.nights,
        guests: { ...draft.guests }, guest: { ...draft.guest, email: draft.guest.email.toLowerCase() }, extras: ex,
        price: { rows: q.rows, total: q.total, vat: q.vat },
        payment: { status: "paid", provider: "demo", method: draft.method, amount: q.total, refunded: 0, transactionId: demoTx(), refunds: [] },
        status: "confirmed", createdAt: at, history: [{ at, what: "Booked and paid (demo)" }]
      };
      Store.upsert(b);
      Bookings.remember(b);
      return b;
    },

    /** After a mobile redirect back from PortOne. Returns booking, or null if this isn't a return. */
    async resumeRedirect() {
      const params = new URLSearchParams(location.search);
      const paymentId = params.get("paymentId");
      if (!REMOTE || !paymentId) return null;
      const pending = JSON.parse(sessionStorage.getItem(PENDING) || "null");
      history.replaceState(null, "", returnUrl());
      if (params.get("code")) {
        const r = await release(paymentId);
        if (r.booking) { Bookings.remember(r.booking); return { booking: r.booking, context: pending?.context }; }
        throw new Error(params.get("message") ? `Payment not completed: ${params.get("message")}` : "Payment was cancelled. You have not been charged.");
      }
      const booking = await complete(paymentId);
      Bookings.remember(booking);
      return { booking, context: pending?.context };
    },

    remember(b) { sessionStorage.setItem(LAST, JSON.stringify(b)); },
    last(code) { const b = JSON.parse(sessionStorage.getItem(LAST) || "null"); return b && b.code === code ? b : REMOTE ? null : Store.get(code); },

    async lookup(code, email) {
      if (REMOTE) return (await api("POST", "/api/bookings/lookup", { code, email })).booking;
      return Store.find(code, email);
    },

    /** Change dates and/or the shuttle. change: { checkIn, checkOut, shuttle }; anything left out stays.
        → { booking, refundedKrw, paidKrw } */
    async change(b, change) {
      const checkIn = change.checkIn || b.checkIn, checkOut = change.checkOut || b.checkOut;
      const shuttle = "shuttle" in change ? cleanShuttle(change.shuttle) : (b.extras && b.extras.shuttle) || null;
      if (REMOTE) {
        const r = await api("POST", "/api/bookings/change", { code: b.code, email: b.guest.email, checkIn, checkOut, extras: { shuttle } });
        if (r.payment) {
          const booking = await payWithPortOne(r.payment, returnUrl({ pay: "portone" }), { page: "manage", email: b.guest.email });
          return { booking, refundedKrw: 0, paidKrw: r.krw };
        }
        return { booking: r.booking, refundedKrw: r.refundedKrw, paidKrw: 0 };
      }
      const datesChanged = checkIn !== b.checkIn || checkOut !== b.checkOut;
      const err = datesChanged ? validateStay(b.property, checkIn, checkOut, b.code) : null;
      if (err) throw new Error(err);
      const ex = { ...(b.extras || {}), shuttle };
      const q = quote(b.property, checkIn, checkOut, b.guests.adults + b.guests.children, ex);
      const delta = q.total - (b.payment.amount - (b.payment.refunded || 0));
      await wait(delta ? 1200 : 300);
      if (delta > 0) b.payment.amount += delta;
      if (delta < 0) {
        b.payment.refunded = (b.payment.refunded || 0) - delta;
        b.payment.refunds.push({ amount: -delta, at: new Date().toISOString() });
        b.payment.status = "partially_refunded";
      }
      const from = D.range(b.checkIn, b.checkOut);
      Object.assign(b, { checkIn, checkOut, nights: q.nights, extras: ex, price: { rows: q.rows, total: q.total, vat: q.vat } });
      stamp(b, datesChanged ? `Dates changed from ${from} to ${D.range(checkIn, checkOut)}` : "Shuttle updated");
      Store.upsert(b);
      return { booking: b, refundedKrw: Math.max(0, -delta), paidKrw: Math.max(0, delta) };
    },
    changeDates(b, checkIn, checkOut) { return Bookings.change(b, { checkIn, checkOut }); },

    /* ---------- reviews ---------- */
    /** Published reviews: the ones copied into config.js plus the server's (or, in demo mode, this browser's). */
    async reviews() {
      const fromConfig = ((C.reviews && C.reviews.items) || []).map((r) => ({ ...r }));
      let more = [];
      try {
        more = REMOTE ? (await api("GET", "/api/reviews")).reviews : Store.reviews().filter((r) => r.status === "published");
      } catch { more = []; }
      return [...more, ...fromConfig].filter((r) => r.rating >= 1 && r.text).sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    },
    /** The guest's own review for this booking, if any. */
    async myReview(b) {
      if (REMOTE) return (await api("POST", "/api/reviews/mine", { code: b.code, email: b.guest.email })).review;
      return Store.reviews().find((r) => r.code === b.code) || null;
    },
    /** review: { rating, text, name, from } */
    async submitReview(b, review) {
      if (REMOTE) return (await api("POST", "/api/reviews", { code: b.code, email: b.guest.email, ...review })).review;
      const list = Store.reviews();
      const old = list.find((r) => r.code === b.code);
      const r = Object.assign(old || { id: "r" + Date.now().toString(36), code: b.code, source: "website", createdAt: new Date().toISOString() },
        { rating: review.rating, text: review.text, name: review.name, from: review.from, date: D.iso(D.today()).slice(0, 7), status: "pending" });
      if (!old) list.push(r);
      Store.saveReviews(list);
      return r;
    },

    async updateDetails(b, fields) {
      if (REMOTE) return (await api("POST", "/api/bookings/details", { code: b.code, email: b.guest.email, ...fields })).booking;
      Object.assign(b.guest, fields); stamp(b, "Guest details updated"); Store.upsert(b); return b;
    },

    /** Guest cancellation; refund per policy. → { booking, refundedKrw } */
    async cancel(b) {
      if (REMOTE) return api("POST", "/api/bookings/cancel", { code: b.code, email: b.guest.email });
      const rf = refundFor(b);
      await wait(900);
      b.payment.refunded = (b.payment.refunded || 0) + rf.amount;
      if (rf.amount) b.payment.refunds.push({ amount: rf.amount, at: new Date().toISOString() });
      b.payment.status = b.payment.refunded >= b.payment.amount ? "refunded" : b.payment.refunded ? "partially_refunded" : "paid";
      b.status = "cancelled"; b.cancelledAt = new Date().toISOString();
      stamp(b, `Cancelled by guest · refund ${window.PJ.money(rf.amount)}`);
      Store.upsert(b);
      return { booking: b, refundedKrw: rf.amount };
    },

    /* ---------- host ---------- */
    host: {
      /** Re-reads the Airbnb calendar now (server only). */
      async syncNow(token) {
        const r = await api("POST", "/api/host/sync", {}, token);
        if (Bookings._calendar) Bookings._calendar.sync = r.sync;
        return r.sync;
      },
      async signIn(pass) {
        if (REMOTE) { await api("GET", "/api/host/bookings", null, pass); return true; }
        return pass === C.hostPasscode;
      },
      async list(token) {
        if (REMOTE) {
          const r = await api("GET", "/api/host/bookings", null, token);
          Object.entries(r.blocks || {}).forEach(([p, n]) => (Bookings._blocks[p] = n));
          Bookings._calendar = r.calendar || null;
          return r.bookings;
        }
        return Store.all();
      },
      async reviews(token) {
        if (REMOTE) return (await api("GET", "/api/host/reviews", null, token)).reviews;
        return Store.reviews();
      },
      /** action: "publish" | "hide" | "delete" | "add"; review fields for "add" */
      async review(token, action, id, fields) {
        if (REMOTE) return (await api("POST", "/api/host/reviews", { action, id, ...(fields || {}) }, token)).reviews;
        let list = Store.reviews();
        if (action === "add") list.push({ id: "r" + Date.now().toString(36), status: "published", createdAt: new Date().toISOString(), ...fields });
        else if (action === "delete") list = list.filter((r) => r.id !== id);
        else { const r = list.find((x) => x.id === id); if (r) r.status = action === "publish" ? "published" : "hidden"; }
        Store.saveReviews(list);
        return list;
      },
      blocks(prop) { return REMOTE ? Bookings._blocks[prop] || [] : Store.hostBlocks()[prop] || []; },
      async setBlocks(token, prop, nights) {
        if (REMOTE) { const r = await api("POST", "/api/host/blocks", { property: prop, nights }, token); Bookings._blocks = r.blocks; return; }
        Store.setHostBlocks(prop, nights);
      },
      async cancel(token, code) {
        if (REMOTE) return (await api("POST", "/api/host/cancel", { code }, token)).booking;
        const b = Store.get(code);
        const due = b.payment.amount - (b.payment.refunded || 0);
        await wait(600);
        b.payment.refunded = (b.payment.refunded || 0) + due;
        b.payment.refunds.push({ amount: due, at: new Date().toISOString() });
        b.payment.status = "refunded"; b.status = "cancelled"; b.cancelledAt = new Date().toISOString();
        stamp(b, `Cancelled by host · refund ${window.PJ.money(due)}`);
        Store.upsert(b);
        return b;
      }
    },
    _blocks: {}
  };

  window.PJ.Bookings = Bookings;
})();
