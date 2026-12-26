/* ==========================================================
   Poranjae — core helpers: dates, money, pricing, reservations,
   shared UI (menu, slideshow, icons).
   ========================================================== */
(function () {
  const C = window.PORANJAE_CONFIG;

  /* ---------------- Visitor preferences: language & display currency ----------------
     Saved in the browser. The server loads this file too (no localStorage
     there), so it always runs in English / KRW. */
  const PREF_KEY = "poranjae.prefs";
  const hasStorage = typeof localStorage !== "undefined";
  const prefs = (() => { try { return (hasStorage && JSON.parse(localStorage.getItem(PREF_KEY))) || {}; } catch { return {}; } })();
  const LANGS = C.languages || [{ code: "en", label: "English", locale: "en-US" }];
  const browserLang = typeof navigator !== "undefined" && /^ko\b/i.test(navigator.language || "") ? "ko" : "en";
  const lang = LANGS.some((l) => l.code === prefs.lang) ? prefs.lang : (LANGS.some((l) => l.code === browserLang) ? browserLang : LANGS[0].code);
  const currency = C.displayCurrencies && C.displayCurrencies[prefs.currency] ? prefs.currency : "KRW";
  if (hasStorage) C.locale = (LANGS.find((l) => l.code === lang) || {}).locale || C.locale;
  const savePrefs = (patch) => { if (hasStorage) localStorage.setItem(PREF_KEY, JSON.stringify(Object.assign({}, prefs, { lang, currency }, patch))); };

  /** Translate an English UI string. `{name}` placeholders are filled from vars. */
  const DICT = ((typeof window !== "undefined" && window.PJ_I18N) || {})[lang] || {};
  function t(str, vars) {
    let out = DICT[str] ?? str;
    if (vars) out = out.replace(/\{(\w+)\}/g, (m, k) => (vars[k] ?? m));
    return out;
  }
  const norm = (s) => s.replace(/\s+/g, " ").trim();
  /** Static HTML: elements marked data-i18n use their English content as the key. */
  function translateDOM(root) {
    if (lang === "en" || !root) return;
    root.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = norm(el.innerHTML);
      if (DICT[key] != null) el.innerHTML = DICT[key];
    });
    root.querySelectorAll("[data-i18n-attr]").forEach((el) => {
      el.dataset.i18nAttr.split(",").forEach((a) => { const v = el.getAttribute(a); if (v && DICT[v] != null) el.setAttribute(a, DICT[v]); });
    });
  }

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
  /** Korean won, always — use for amounts that are actually charged/refunded. */
  const moneyKRW = (n) => "₩" + Math.round(n).toLocaleString("en-US");
  /** Price in the visitor's display currency (an estimate unless KRW). */
  function money(n) {
    if (currency === "KRW") return moneyKRW(n);
    const cur = C.displayCurrencies[currency];
    const v = n / cur.rate;
    return new Intl.NumberFormat(C.locale, { style: "currency", currency, maximumFractionDigits: cur.decimals ?? 0, minimumFractionDigits: 0 }).format(n < 0 ? -Math.abs(v) : v);
  }
  /** Charged amount: KRW, plus the visitor's currency in brackets. */
  const moneyBoth = (n) => currency === "KRW" ? moneyKRW(n) : `${moneyKRW(n)} (≈ ${money(n)})`;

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
    reviews() { return read("poranjae.reviews.v1", []); },
    saveReviews(list) { write("poranjae.reviews.v1", list); },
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
  /* ---------------- Shuttle ----------------
     extras.shuttle = { arrival: "14:30" | null, departure: "10:00" | null, note }.
     One ride each way, priced per ride (config.shuttle). */
  const shuttleRides = (s) => s ? (s.arrival ? 1 : 0) + (s.departure ? 1 : 0) : 0;
  /** Tidy a shuttle request from a form or the network. Returns null for "no shuttle". */
  function cleanShuttle(s) {
    if (!s || !C.shuttle?.enabled) return null;
    const time = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || "")) ? String(v) : null;
    const out = { arrival: time(s.arrival), departure: time(s.departure), note: String(s.note || "").trim().slice(0, 300) };
    return shuttleRides(out) ? out : null;
  }

  function quote(propId, checkIn, checkOut, guestsCount, extras) {
    const p = C.properties[propId];
    const nights = D.nights(checkIn, checkOut);
    const n = nights.length;
    let weekday = 0, weekend = 0;
    nights.forEach((s) => { const dow = D.parse(s).getDay(); (dow === 5 || dow === 6) ? weekend++ : weekday++; });
    const lodging = weekday * p.nightly + weekend * p.weekendNightly;
    const extraGuests = Math.max(0, (guestsCount || 0) - p.baseGuests);
    const extra = extraGuests * p.extraGuestFee * n;
    const discount = n >= 7 ? Math.round((lodging * p.weeklyDiscount) / 1000) * 1000 : 0;
    const rides = C.shuttle?.enabled ? shuttleRides(extras && extras.shuttle) : 0;
    const shuttle = rides * (C.shuttle?.pricePerRide || 0);
    const total = lodging + extra - discount + p.cleaningFee + shuttle;
    const vat = Math.round(total - total / (1 + C.vatIncludedRate));
    const rows = [];
    if (weekday) rows.push({ type: "weeknight", unit: p.nightly, count: weekday, amount: weekday * p.nightly });
    if (weekend) rows.push({ type: "weekend", unit: p.weekendNightly, count: weekend, amount: weekend * p.weekendNightly });
    if (extra) rows.push({ type: "extra", count: extraGuests, nights: n, amount: extra });
    if (discount) rows.push({ type: "discount", pct: Math.round(p.weeklyDiscount * 100), amount: -discount, discount: true });
    rows.push({ type: "cleaning", amount: p.cleaningFee });
    if (rides) rows.push({ type: "shuttle", unit: C.shuttle.pricePerRide, count: rides, amount: shuttle });
    rows.forEach((r) => { r.label = rowLabel(r, true); });
    return { nights: n, rows, total, vat };
  }

  /** Label for a price row, in the visitor's language and currency.
      Rows saved before rows were typed only have `label`. */
  function rowLabel(r, english) {
    const tr = english ? (x, v) => x.replace(/\{(\w+)\}/g, (m, k) => v[k]) : t;
    const m = english ? moneyKRW : money;
    switch (r.type) {
      case "weeknight": return tr(r.count > 1 ? "{price} × {n} weeknights" : "{price} × {n} weeknight", { price: m(r.unit), n: r.count });
      case "weekend": return tr(r.count > 1 ? "{price} × {n} weekend nights" : "{price} × {n} weekend night", { price: m(r.unit), n: r.count });
      case "extra": return tr(r.count > 1 ? "Extra guests ({n}) × {nights} nights *" : "Extra guest ({n}) × {nights} nights *", { n: r.count, nights: r.nights });
      case "discount": return tr("Weekly stay −{pct}%", { pct: r.pct });
      case "cleaning": return tr("Cleaning fee", {});
      case "shuttle": return tr(r.count > 1 ? "Shuttle · {n} rides × {price}" : "Shuttle · {n} ride × {price}", { n: r.count, price: m(r.unit) });
      default: return r.label;
    }
  }
  /** "* Rate covers 6 guests…" note, shown whenever a breakdown has an extra-guest row. */
  const extraGuestNote = (p) => t("* The rate covers up to {base} guests. Each extra guest (up to {max} in total) is {fee} per night.", { base: p.baseGuests, max: p.maxGuests, fee: money(p.extraGuestFee) });

  /* ---------------- Calendar entries ----------------
     One all-day entry from check-in to check-out. The UID stays the same for a
     booking, so an updated file (sent again when dates change) replaces the
     old entry in apps that support it; `sequence` must go up each time. */
  const icsText = (s) => String(s).replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1");
  function stayDetails(res, manageUrl) {
    const p = C.properties[res.property];
    const lines = [`Reservation ${res.code}`, `Check-in from ${C.checkInTime}, check-out by ${C.checkOutTime}.`];
    const sh = res.extras && res.extras.shuttle;
    if (sh && sh.arrival) lines.push(`Shuttle pickup on arrival at ${sh.arrival}.`);
    if (sh && sh.departure) lines.push(`Shuttle on departure at ${sh.departure}.`);
    if (manageUrl) lines.push(`Manage your reservation: ${manageUrl}`);
    if (C.contact.mapsUrl) lines.push(`Map: ${C.contact.mapsUrl}`);
    lines.push(`Questions: ${C.contact.email}`);
    return { title: `Stay at ${p.name}`, where: `${p.name}, ${C.contact.address}`, text: lines.join("\n") };
  }
  function stayIcs(res, { manageUrl = "", sequence = 0, cancelled = false, stamp = new Date() } = {}) {
    const d = (s) => s.replace(/-/g, ""), x = stayDetails(res, manageUrl);
    return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Poranjae//Booking//EN", "CALSCALE:GREGORIAN", `METHOD:${cancelled ? "CANCEL" : "PUBLISH"}`,
      "BEGIN:VEVENT", `UID:${res.code}@poranjae`, `SEQUENCE:${sequence}`, `DTSTAMP:${stamp.toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`,
      `DTSTART;VALUE=DATE:${d(res.checkIn)}`, `DTEND;VALUE=DATE:${d(res.checkOut)}`,
      `SUMMARY:${icsText(x.title)}`, `LOCATION:${icsText(x.where)}`, `DESCRIPTION:${icsText(x.text)}`,
      ...(C.contact.mapsUrl ? [`URL:${C.contact.mapsUrl}`] : []), `STATUS:${cancelled ? "CANCELLED" : "CONFIRMED"}`, "TRANSP:TRANSPARENT",
      "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
  }
  /** Google Calendar's "add event" page, filled in. */
  function googleCalUrl(res, manageUrl) {
    const x = stayDetails(res, manageUrl), d = (s) => s.replace(/-/g, "");
    return "https://calendar.google.com/calendar/render?" + new URLSearchParams({ action: "TEMPLATE", text: x.title, dates: `${d(res.checkIn)}/${d(res.checkOut)}`, details: x.text, location: x.where });
  }

  /* ---------------- Gallery ----------------
     config.gallery = { spaces: [...], details: [...] }, each section
     { id, title, photos: [{ src, caption, featured }] }. Empty sections are
     skipped. Photos are numbered in page order for #photo-n links. */
  function gallerySections() {
    const g = C.gallery || {};
    const list = Array.isArray(g) ? [{ id: "photos", title: "", group: "spaces", photos: g }]
      : [...(g.spaces || []).map((x) => ({ ...x, group: "spaces" })), ...(g.details || []).map((x) => ({ ...x, group: "details" }))];
    let n = 0;
    return list.filter((x) => x.photos && x.photos.length).map((x) => ({ ...x, photos: x.photos.map((p) => ({ ...p, n: ++n, section: x.title })) }));
  }
  const galleryPhotos = () => gallerySections().flatMap((x) => x.photos);

  /* ---------------- Reviews ----------------
     list: [{ source: "airbnb" | "google" | "website", rating 1–5, … }] */
  function reviewSummary(list) {
    const avg = (xs) => xs.length ? Math.round((xs.reduce((a, r) => a + r.rating, 0) / xs.length) * 10) / 10 : null;
    const by = {};
    list.forEach((r) => { (by[r.source] = by[r.source] || []).push(r); });
    return { count: list.length, average: avg(list), sources: Object.entries(by).map(([source, xs]) => ({ source, count: xs.length, average: avg(xs) })) };
  }

  /* ---------------- Availability checks ---------------- */
  function validateStay(propId, checkIn, checkOut, exceptCode, blockedSet) {
    const p = C.properties[propId];
    if (!p) return t("Unknown house.");
    if (p.status !== "open") return t("{name} is not open for booking yet.", { name: p.name });
    const a = D.parse(checkIn), b = D.parse(checkOut);
    if (!a || !b) return t("Choose your check-in and check-out dates.");
    if (a < D.today()) return t("Check-in can't be in the past.");
    const n = D.diffDays(checkIn, checkOut);
    if (n < p.minNights) return t("Minimum stay is {n} nights.", { n: p.minNights });
    if (n > p.maxNights) return t("Maximum stay is {n} nights.", { n: p.maxNights });
    const blocked = blockedSet || Store.unavailableNights(propId, exceptCode);
    if (D.nights(checkIn, checkOut).some((x) => blocked.has(x))) return t("Some of those nights are already booked.");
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
  const fmtCharge = ({ amount, currency }) => currency === "USD" ? "US$" + (amount / 100).toFixed(2) : moneyKRW(amount);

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
    if (p.bedrooms) rows.push([icon.bed, t("{n} Bedrooms", { n: p.bedrooms })]);
    if (p.bathrooms) rows.push([icon.bath, t("{n} Bathrooms", { n: p.bathrooms })]);
    if (p.sizeSqm) rows.push([icon.area, t("{n} sq.m", { n: p.sizeSqm })]);
    rows.push([icon.bus, t("2 min walk to the nearest bus stop")]);
    rows.push([icon.train, t("5 min walk from Hyehwa Station")]);
    rows.push([icon.pin, t("In the heart of Jongno")]);
    return rows.map(([i, t]) => `<li>${i}<span>${t}</span></li>`).join("");
  }

  const instagramIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4.2"/><circle cx="17.4" cy="6.6" r="1.1" fill="currentColor" stroke="none"/></svg>';
  const contactHTML = () => {
    const ig = C.contact.instagram;
    return `<a href="mailto:${C.contact.email}">${C.contact.email}</a>` +
      (ig ? `<a class="ig" href="${ig.url}" target="_blank" rel="noopener">${instagramIcon}<span>${ig.handle}</span></a>` : "") +
      (C.contact.mapsUrl ? `<a class="ig" href="${C.contact.mapsUrl}" target="_blank" rel="noopener">${icon.pin}<span>${t("Find us on Google Maps")}</span></a>` : "");
  };

  /* ---------------- Shared chrome ---------------- */
  function chrome(current) {
    document.documentElement.lang = lang;
    document.documentElement.dataset.lang = lang;
    if (lang === "ko" && !document.getElementById("font-ko")) {
      const f = document.createElement("link"); f.id = "font-ko"; f.rel = "stylesheet";
      f.href = "https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;600;700&family=Noto+Serif+KR:wght@400;500;600&display=swap";
      document.head.append(f);
    }
    if (!document.querySelector('link[rel="icon"]')) {
      const fav = document.createElement("link"); fav.rel = "icon"; fav.type = "image/svg+xml"; fav.href = "assets/favicon.svg"; document.head.append(fav);
    }
    const top = document.createElement("header");
    top.className = "topbar";
    // Language switch sits in the bar itself, next to Menu.
    const langs = LANGS.map((l) => `<button type="button" data-lang="${l.code}" lang="${l.code}" aria-pressed="${l.code === lang}" aria-label="${l.label}">${l.short || l.code.toUpperCase()}</button>`).join("");
    top.innerHTML = `<a class="topbar__name" href="index.html">Poranjae</a>
      <div class="topbar__right">
        <div class="topbar__lang" role="group" aria-label="${t("Language")}">${langs}</div>
        <button class="topbar__menu" aria-expanded="false" aria-controls="site-menu">${t("Menu")}</button>
      </div>`;
    const menu = document.createElement("nav");
    menu.className = "menu"; menu.id = "site-menu"; menu.setAttribute("aria-label", "Site");
    const links = [["index.html", "Home"], ["about.html", "About"], ["gallery.html", "Gallery"], ["booking.html", "Book Your Stay"], ["manage.html", "Manage Reservation"]];
    const curs = Object.keys(C.displayCurrencies || { KRW: 1 });
    menu.innerHTML = `<button class="menu__close">${t("Close")}</button>` +
      links.map(([h, x]) => `<a class="menu__link" href="${h}"${h === current ? ' aria-current="page"' : ""}>${t(x)}</a>`).join("") +
      `<div class="menu__prefs">
        <label class="menu__pref"><span>${t("Currency")}</span><select id="menu-currency">${curs.map((c) =>
          `<option value="${c}" ${c === currency ? "selected" : ""}>${c} ${C.displayCurrencies[c].symbol || ""}</option>`).join("")}</select></label>
      </div>` +
      `<div class="menu__foot">${contactHTML()}<span>${C.contact.phone}</span></div>`;
    const page = document.querySelector(".page");
    page.prepend(top); document.body.append(menu);
    const btn = top.querySelector(".topbar__menu");
    const set = (open) => { menu.classList.toggle("is-open", open); btn.setAttribute("aria-expanded", open); document.body.style.overflow = open ? "hidden" : ""; };
    btn.addEventListener("click", () => set(true));
    menu.querySelector(".menu__close").addEventListener("click", () => set(false));
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") set(false); });
    // Changing language/currency reloads so every price and label is redrawn.
    top.querySelectorAll("[data-lang]").forEach((b) => b.addEventListener("click", () => {
      if (b.dataset.lang === lang) return set(false);
      savePrefs({ lang: b.dataset.lang }); location.reload();
    }));
    menu.querySelector("#menu-currency").addEventListener("change", (e) => { savePrefs({ currency: e.target.value }); location.reload(); });
    translateDOM(document);
    // Runs once the page script has filled in its content.
    requestAnimationFrame(motion);
  }

  /* ---------- Motion: scroll reveals, parallax, tucking header ----------
     Headings rise in letter by letter, blocks fade up from 98% scale as they
     enter the viewport, hero text and photos drift slower than the page, and
     the top bar slides away while scrolling down. Skipped entirely for
     visitors who ask for reduced motion. */
  const HEADINGS = ".about-hero h1, .about-section h2, .split h2, .rail__head h2, .band h2, .cta-band h2, .gallery-group__title";
  const BLOCKS = [".about-section > :not(:first-child)", ".split__text > :not(h2)", ".split__media",
    ".rail__stage", ".cta-band > :not(h2)", ".band__inner > :not(h2)", ".about-hero p", ".about-hero .eyebrow"].join(",");

  function splitLetters(h) {
    if (h.dataset.split) return;
    h.dataset.split = "1";
    h.setAttribute("aria-label", h.textContent.replace(/\s+/g, " ").trim());
    let i = 0;
    const walk = (node) => [...node.childNodes].forEach((n) => {
      if (n.nodeType === 1) return walk(n);
      if (n.nodeType !== 3 || !n.textContent.trim()) return;
      const frag = document.createDocumentFragment();
      n.textContent.split(/(\s+)/).forEach((part) => {
        if (!part) return;
        if (/^\s+$/.test(part)) return frag.append(" ");
        const w = document.createElement("span"); w.className = "w"; w.setAttribute("aria-hidden", "true");
        [...part].forEach((c) => { const ch = document.createElement("span"); ch.className = "ch"; ch.textContent = c; ch.style.setProperty("--i", Math.min(i++, 40)); w.append(ch); });
        frag.append(w);
      });
      n.replaceWith(frag);
    });
    walk(h);
  }

  function motion() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
    document.documentElement.classList.add("motion");
    const io = new IntersectionObserver((entries) => entries.forEach((e) => {
      if (!e.isIntersecting) return;
      e.target.classList.add("is-in"); io.unobserve(e.target);
    }), { rootMargin: "0px 0px -10% 0px" });
    document.querySelectorAll(HEADINGS).forEach((h) => { splitLetters(h); h.classList.add("rv-text"); io.observe(h); });
    document.querySelectorAll(BLOCKS).forEach((b, n, all) => {
      b.classList.add("rv");
      // siblings that arrive together come in one after another
      const sib = [...b.parentElement.children].filter((c) => c.classList.contains("rv")).indexOf(b);
      b.style.setProperty("--d", `${Math.min(sib, 4) * 90}ms`);
      io.observe(b);
    });

    const bar = document.querySelector(".topbar"), menu = document.getElementById("site-menu");
    const heroText = document.querySelector(".about-hero"); // not .inner__head: the steps sit right under it
    const media = [...document.querySelectorAll(".split__media img, .band__bg")];
    let lastY = scrollY, ticking = false;
    const frame = () => {
      ticking = false;
      const y = scrollY, vh = innerHeight;
      if (bar && !(menu && menu.classList.contains("is-open"))) {
        if (y > 160 && y > lastY + 4) bar.classList.add("is-tucked");
        else if (y < lastY - 4 || y <= 160) bar.classList.remove("is-tucked");
      }
      lastY = y;
      if (heroText && y < vh * 1.2) {
        heroText.style.transform = `translate3d(0, ${(y * 0.35).toFixed(1)}px, 0)`;
        heroText.style.opacity = Math.max(0, 1 - y / (vh * 0.7)).toFixed(3);
      }
      media.forEach((m) => {
        const r = m.parentElement.getBoundingClientRect();
        if (r.bottom < 0 || r.top > vh) return;
        const p = (r.top + r.height / 2 - vh / 2) / (vh / 2 + r.height / 2); // -1 … 1
        m.style.transform = `translate3d(0, ${(p * -7).toFixed(2)}%, 0) scale(${m.classList.contains("band__bg") ? 1.18 : 1.14})`;
      });
    };
    addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(frame); } }, { passive: true });
    frame();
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
      <div><div class="footer__brand">Poranjae</div><div style="margin-top:12px">${t(C.contact.address)}</div></div>
      <div class="footer__nav"><a href="about.html">${t("About")}</a><a href="gallery.html">${t("Gallery")}</a><a href="booking.html">${t("Book")}</a><a href="manage.html">${t("Manage reservation")}</a></div>
      <div class="footer__contact">${contactHTML()}</div>
    </div>`;
    document.body.append(f);
  }

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  window.PJ = { C, D, money, moneyKRW, moneyBoth, t, lang, currency, translateDOM, rowLabel, extraGuestNote, Store, shuttleRides, cleanShuttle, stayIcs, googleCalUrl, reviewSummary, gallerySections, galleryPhotos, quote, validateStay, refundFor, PAY_METHODS, payMethodsEnabled, chargeAmount, fmtCharge, icon, factsHTML, photoUrl, chrome, motion, slideshow, staticBg, footer, esc };
})();
