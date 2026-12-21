/* ==========================================================
   Poranjae — core helpers: dates, money, pricing, reservations,
   shared UI (menu, slideshow, icons).
   ========================================================== */
(function () {
  const C = window.PORANJAE_CONFIG;

  /* ---------------- Dates (local, YYYY-MM-DD strings) ---------------- */
  const pad = (n) => String(n).padStart(2, "0");
  const D = {
    iso(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; },
    parse(s) {
      if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
      const [y, m, d] = s.split("-").map(Number);
      const dt = new Date(y, m - 1, d);
      return dt.getMonth() === m - 1 ? dt : null;
    },
    today() { const t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate()); },
    addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; },
    diffDays(a, b) { return Math.round((D.parse(b) - D.parse(a)) / 86400000); },
    nights(checkIn, checkOut) {
      const out = []; let d = D.parse(checkIn); const end = D.parse(checkOut);
      while (d < end) { out.push(D.iso(d)); d = D.addDays(d, 1); }
      return out;
    },
    fmt(s, opts) {
      const d = typeof s === "string" ? D.parse(s) : s;
      return d.toLocaleDateString(C.locale, opts || { weekday: "short", month: "short", day: "numeric", year: "numeric" });
    },
    fmtShort(s) { return D.fmt(s, { month: "short", day: "numeric" }); },
    range(a, b) {
      const da = D.parse(a), db = D.parse(b);
      const sameYear = da.getFullYear() === db.getFullYear();
      return `${D.fmt(a, { month: "short", day: "numeric", year: sameYear ? undefined : "numeric" })} – ${D.fmt(b, { month: "short", day: "numeric", year: "numeric" })}`;
    }
  };

  /* ---------------- Money ---------------- */
  const money = (n) => "₩" + Math.round(n).toLocaleString("en-US");

  /* ---------------- Store (browser localStorage) ----------------
     A small persistence layer so the whole flow works without a server.
     Swap these functions for API calls when a backend is added. */
  const KEY_RES = "poranjae.reservations.v1";
  const KEY_BLOCKS = "poranjae.blocks.v1";
  const read = (k, fb) => { try { return JSON.parse(localStorage.getItem(k)) ?? fb; } catch { return fb; } };
  const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));

  const Store = {
    all() { return read(KEY_RES, []); },
    saveAll(list) { write(KEY_RES, list); },
    get(code) { return Store.all().find((r) => r.code === code) || null; },
    find(code, email) {
      code = String(code || "").trim().toUpperCase();
      email = String(email || "").trim().toLowerCase();
      return Store.all().find((r) => r.code === code && r.guest.email.toLowerCase() === email) || null;
    },
    upsert(res) {
      const list = Store.all(); const i = list.findIndex((r) => r.code === res.code);
      res.updatedAt = new Date().toISOString();
      if (i >= 0) list[i] = res; else list.push(res);
      Store.saveAll(list); return res;
    },
    newCode() {
      const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
      let code;
      do {
        code = "PJ-" + Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
      } while (Store.get(code));
      return code;
    },
    // Nights the server reports as taken (PortOne mode). Filled by Bookings.
    remote: {},
    setRemoteNights(propId, nights) { Store.remote[propId] = new Set(nights); },
    hostBlocks() { return read(KEY_BLOCKS, {}); },
    setHostBlocks(propId, dates) { const b = Store.hostBlocks(); b[propId] = [...new Set(dates)].sort(); write(KEY_BLOCKS, b); },

    /** Set of nights (YYYY-MM-DD) that can't be booked. `exceptCode` lets a
        guest change their own dates without colliding with themselves. */
    unavailableNights(propId, exceptCode) {
      const p = C.properties[propId]; const set = new Set(p ? p.blocked : []);
      // PortOne mode: the server is the only source of truth for taken nights
      if (C.payment.provider === "portone") { (Store.remote[propId] || []).forEach((d) => set.add(d)); return set; }
      (Store.hostBlocks()[propId] || []).forEach((d) => set.add(d));
      Store.all().forEach((r) => {
        if (r.property !== propId || r.status === "cancelled" || r.code === exceptCode) return;
        D.nights(r.checkIn, r.checkOut).forEach((n) => set.add(n));
      });
      return set;
    }
  };

  /* ---------------- Pricing ---------------- */
  function quote(propId, checkIn, checkOut, guestsCount) {
    const p = C.properties[propId];
    const nights = D.nights(checkIn, checkOut);
    const n = nights.length;
    let weekday = 0, weekend = 0;
    nights.forEach((s) => { const dow = D.parse(s).getDay(); (dow === 5 || dow === 6) ? weekend++ : weekday++; });
    const lodging = weekday * p.nightly + weekend * p.weekendNightly;
    const extraGuests = Math.max(0, (guestsCount || 0) - p.baseGuests);
    const extra = extraGuests * p.extraGuestFee * n;
    const discount = n >= 7 ? Math.round((lodging * p.weeklyDiscount) / 1000) * 1000 : 0;
    const total = lodging + extra - discount + p.cleaningFee;
    const vat = Math.round(total - total / (1 + C.vatIncludedRate));
    const rows = [];
    if (weekday) rows.push({ label: `${money(p.nightly)} × ${weekday} weeknight${weekday > 1 ? "s" : ""}`, amount: weekday * p.nightly });
    if (weekend) rows.push({ label: `${money(p.weekendNightly)} × ${weekend} weekend night${weekend > 1 ? "s" : ""}`, amount: weekend * p.weekendNightly });
    if (extra) rows.push({ label: `Extra guest${extraGuests > 1 ? "s" : ""} (${extraGuests}) × ${n} night${n > 1 ? "s" : ""}`, amount: extra });
    if (discount) rows.push({ label: `Weekly stay −${Math.round(p.weeklyDiscount * 100)}%`, amount: -discount, discount: true });
    rows.push({ label: "Cleaning fee", amount: p.cleaningFee });
    return { nights: n, rows, total, vat };
  }

  /* ---------------- Availability checks ---------------- */
  function validateStay(propId, checkIn, checkOut, exceptCode, blockedSet) {
    const p = C.properties[propId];
    if (!p) return "Unknown house.";
    if (p.status !== "open") return `${p.name} is not open for booking yet.`;
    const a = D.parse(checkIn), b = D.parse(checkOut);
    if (!a || !b) return "Choose your check-in and check-out dates.";
    if (a < D.today()) return "Check-in can't be in the past.";
    const n = D.diffDays(checkIn, checkOut);
    if (n < p.minNights) return `Minimum stay is ${p.minNights} nights.`;
    if (n > p.maxNights) return `Maximum stay is ${p.maxNights} nights.`;
    const blocked = blockedSet || Store.unavailableNights(propId, exceptCode);
    if (D.nights(checkIn, checkOut).some((x) => blocked.has(x))) return "Some of those nights are already booked.";
    return null;
  }

  function refundFor(res, onDate) {
    const days = D.diffDays(D.iso(onDate || D.today()), res.checkIn);
    const rule = C.cancellation.find((r) => days >= r.daysBefore) || C.cancellation[C.cancellation.length - 1];
    const paid = res.payment ? res.payment.amount - (res.payment.refunded || 0) : 0;
    return { days, rule, amount: Math.round(paid * rule.refund) };
  }

  /* ---------------- Payment methods ----------------
     Each method maps to a PortOne channel (see config.payment.portone). */
  const PAY_METHODS = [
    { id: "card",       group: "domestic",      channel: "domestic",      payMethod: "CARD",     label: "Korean card",  sub: "국내 카드" },
    { id: "kakaopay",   group: "domestic",      channel: "domestic",      payMethod: "EASY_PAY", easyPayProvider: "KAKAOPAY", label: "KakaoPay", sub: "카카오페이" },
    { id: "naverpay",   group: "domestic",      channel: "domestic",      payMethod: "EASY_PAY", easyPayProvider: "NAVERPAY", label: "NaverPay", sub: "네이버페이" },
    { id: "tosspay",    group: "domestic",      channel: "domestic",      payMethod: "EASY_PAY", easyPayProvider: "TOSSPAY",  label: "Toss Pay", sub: "토스페이" },
    { id: "intl_card",  group: "international", channel: "international", payMethod: "CARD",     label: "International card", sub: "Visa · Mastercard · JCB · Amex · UnionPay" },
    { id: "paypal",     group: "international", channel: "paypal",        payMethod: "PAYPAL",   label: "PayPal", sub: "Charged in USD" }
  ];
  const payMethodsEnabled = () => PAY_METHODS.filter((m) => {
    const ch = C.payment.portone.channels[m.channel];
    return C.payment.provider === "demo" ? m.channel !== "paypal" || ch.enabled : ch && ch.enabled;
  });

  /** KRW price → the amount PortOne expects for a channel (minor units). */
  function chargeAmount(krw, channelName) {
    const ch = C.payment.portone.channels[channelName];
    if (!ch || ch.currency === "KRW") return { amount: krw, currency: "KRW" };
    if (ch.currency === "USD") return { amount: Math.ceil((krw / ch.krwPerUsd) * 100), currency: "USD" };
    throw new Error("Unsupported currency " + ch.currency);
  }
  const fmtCharge = ({ amount, currency }) => currency === "USD" ? "US$" + (amount / 100).toFixed(2) : money(amount);

  /* ---------------- Icons ---------------- */
  const icon = {
    bed: '<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 31V12m30 19V12M5 23h30M5 31h30"/><path d="M8 23v-6.5c0-1.4 1.1-2.5 2.5-2.5h6c1.4 0 2.5 1.1 2.5 2.5V23m2 0v-6.5c0-1.4 1.1-2.5 2.5-2.5h6c1.4 0 2.5 1.1 2.5 2.5V23"/></svg>',
    bath: '<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="4" width="30" height="32" rx="4"/><path d="M12 19a8 8 0 0 1 16 0"/><path d="M11 19h18"/><g fill="currentColor" stroke="none"><circle cx="15" cy="24" r="1.4"/><circle cx="20" cy="24" r="1.4"/><circle cx="25" cy="24" r="1.4"/><circle cx="15" cy="29" r="1.4"/><circle cx="20" cy="29" r="1.4"/><circle cx="25" cy="29" r="1.4"/></g></svg>',
    area: '<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="32" height="30" rx="3"/><path d="M10 17v-6h6M30 23v6h-6"/></svg>',
    bus: '<svg viewBox="0 0 40 40" fill="currentColor"><path d="M8 9c0-3 5-5 12-5s12 2 12 5v20c0 1.5-.8 2.6-2 3.2V35a1.5 1.5 0 0 1-1.5 1.5h-2A1.5 1.5 0 0 1 25 35v-2H15v2a1.5 1.5 0 0 1-1.5 1.5h-2A1.5 1.5 0 0 1 10 35v-2.8C8.8 31.6 8 30.5 8 29V9Zm4 3v8h16v-8H12Zm1.5 13.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm13 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z"/></svg>',
    train: '<svg viewBox="0 0 40 40" fill="currentColor"><path d="M20 3c-7.5 0-12 1.3-12 6v18c0 2.9 2.4 5.3 5.3 5.3L11 35v1h3.2l3-3.7h5.6l3 3.7H29v-1l-2.3-2.7C29.6 32.3 32 29.9 32 27V9c0-4.7-4.5-6-12-6Zm-7.5 23.5a2.5 2.5 0 1 1 0-.01ZM12 18v-8h7v8h-7Zm9 0v-8h7v8h-7Zm6.5 8.5a2.5 2.5 0 1 1 0-.01Z"/><circle cx="13.5" cy="25.5" r="2.3"/><circle cx="26.5" cy="25.5" r="2.3"/></svg>',
    pin: '<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M27 17.5c0 7.5-10 16.5-10 16.5S7 25 7 17.5a10 10 0 0 1 13.5-9.4"/><circle cx="17" cy="17.5" r="3.5"/><path d="M30 4v10M25 9h10"/></svg>',
    chevL: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 6-6 6 6 6"/></svg>',
    chevR: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>',
    chevD: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 9 7 7 7-7"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>'
  };

  function factsHTML(p) {
    const rows = [];
    if (p.bedrooms) rows.push([icon.bed, `${p.bedrooms} Bedrooms`]);
    if (p.bathrooms) rows.push([icon.bath, `${p.bathrooms} Bathrooms`]);
    if (p.sizeSqm) rows.push([icon.area, `${p.sizeSqm} sq.m`]);
    rows.push([icon.bus, "2 min walk to the nearest bus stop"]);
    rows.push([icon.train, "5 min walk from Hyehwa Station"]);
    rows.push([icon.pin, "In the heart of Jongno"]);
    return rows.map(([i, t]) => `<li>${i}<span>${t}</span></li>`).join("");
  }

  /* ---------------- Shared chrome ---------------- */
  function chrome(current) {
    const top = document.createElement("header");
    top.className = "topbar";
    top.innerHTML = `<a class="topbar__logo" href="index.html">Poranjae</a>
      <button class="topbar__menu" aria-expanded="false" aria-controls="site-menu">Menu</button>`;
    const menu = document.createElement("nav");
    menu.className = "menu"; menu.id = "site-menu"; menu.setAttribute("aria-label", "Site");
    const links = [["index.html", "Home"], ["about.html", "About"], ["booking.html", "Book Your Stay"], ["manage.html", "Manage Reservation"]];
    menu.innerHTML = `<button class="menu__close">Close</button>` +
      links.map(([h, t]) => `<a href="${h}"${h === current ? ' aria-current="page"' : ""}>${t}</a>`).join("") +
      `<div class="menu__foot">${C.contact.email} · ${C.contact.phone}</div>`;
    const page = document.querySelector(".page");
    page.prepend(top); document.body.append(menu);
    const btn = top.querySelector(".topbar__menu");
    const set = (open) => { menu.classList.toggle("is-open", open); btn.setAttribute("aria-expanded", open); document.body.style.overflow = open ? "hidden" : ""; };
    btn.addEventListener("click", () => set(true));
    menu.querySelector(".menu__close").addEventListener("click", () => set(false));
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") set(false); });
  }

  // Photo paths are relative to the page, but a url() inside a CSS variable is
  // resolved against the stylesheet (css/), so hand the browser absolute URLs.
  const photoUrl = (src) => `url('${new URL(src, document.baseURI).href}')`;

  /** Background slideshow; returns controller {go(i), on(cb)} */
  function slideshow(el, { auto = true, photos = C.photos } = {}) {
    el.innerHTML = photos.map(() => '<div class="bg__slide"></div>').join("") + '<div class="bg__veil"></div>';
    const slides = [...el.querySelectorAll(".bg__slide")];
    // Load photos as they're needed (current + next) instead of all at once.
    const load = (n) => { const s = slides[(n + slides.length) % slides.length]; if (s && !s.dataset.loaded) { s.dataset.loaded = "1"; s.style.setProperty("--photo", photoUrl(photos[(n + slides.length) % slides.length])); } };
    let i = 0, timer = null; const subs = [];
    const go = (n) => {
      slides[i].classList.remove("is-active");
      i = (n + slides.length) % slides.length;
      load(i); load(i + 1);
      slides[i].classList.add("is-active");
      subs.forEach((f) => f(i));
    };
    load(0); load(1);
    const start = () => { if (auto && slides.length > 1) { clearInterval(timer); timer = setInterval(() => go(i + 1), C.slideIntervalMs); } };
    slides[0].classList.add("is-active");
    start();
    return { go(n) { go(n); start(); }, on(f) { subs.push(f); }, count: slides.length };
  }

  function staticBg(el, src) {
    el.classList.add("bg--static");
    const idx = Math.max(0, C.photos.indexOf(src));
    // keep the nth-child fallback gradient matching the chosen photo
    el.innerHTML = Array.from({ length: idx }, () => '<div class="bg__slide" style="display:none"></div>').join("") +
      `<div class="bg__slide" style="--photo:${photoUrl(src)}"></div><div class="bg__veil bg__veil--strong"></div>`;
  }

  function footer() {
    const f = document.createElement("footer");
    f.className = "footer";
    f.innerHTML = `<div class="frame">
      <div><div class="footer__brand">Poranjae</div><div style="margin-top:8px">${C.contact.address}</div></div>
      <div><a href="about.html">About</a><a href="booking.html">Book</a><a href="manage.html">Manage reservation</a><a href="mailto:${C.contact.email}">${C.contact.email}</a></div>
    </div>`;
    document.body.append(f);
  }

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  window.PJ = { C, D, money, Store, quote, validateStay, refundFor, PAY_METHODS, payMethodsEnabled, chargeAmount, fmtCharge, icon, factsHTML, photoUrl, chrome, slideshow, staticBg, footer, esc };
})();
