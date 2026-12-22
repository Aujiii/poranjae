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
    if (weekday) rows.push({ type: "weeknight", unit: p.nightly, count: weekday, amount: weekday * p.nightly });
    if (weekend) rows.push({ type: "weekend", unit: p.weekendNightly, count: weekend, amount: weekend * p.weekendNightly });
    if (extra) rows.push({ type: "extra", count: extraGuests, nights: n, amount: extra });
    if (discount) rows.push({ type: "discount", pct: Math.round(p.weeklyDiscount * 100), amount: -discount, discount: true });
    rows.push({ type: "cleaning", amount: p.cleaningFee });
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
      default: return r.label;
    }
  }
  /** "* Rate covers 6 guests…" note, shown whenever a breakdown has an extra-guest row. */
  const extraGuestNote = (p) => t("* The rate covers up to {base} guests. Each extra guest (up to {max} in total) is {fee} per night.", { base: p.baseGuests, max: p.maxGuests, fee: money(p.extraGuestFee) });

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

  /* ---------------- Logo ---------------- */
  const LOGO_PATHS = ["M90.7949 107.602C90.6886 107.526 90.5566 107.492 90.4264 107.51C90.2963 107.529 90.1788 107.597 90.0996 107.701C90.0204 107.805 89.9857 107.937 90.0027 108.067C90.0198 108.198 90.0875 108.316 90.1895 108.398C90.1895 108.398 90.1895 108.398 90.1895 108.398C92.109 109.841 94.085 110.973 96.1888 112.088C114.876 121.552 136.151 124.372 156.889 124.496C158.556 124.498 160.155 124.477 161.817 124.431C181.314 123.858 200.841 119.88 218.55 111.679C220.622 110.699 222.767 109.622 224.744 108.432C224.855 108.363 224.936 108.254 224.969 108.127C225.002 108 224.983 107.865 224.918 107.752C224.852 107.639 224.744 107.557 224.617 107.523C224.49 107.489 224.355 107.506 224.241 107.568C224.241 107.568 224.241 107.568 224.241 107.568C222.276 108.588 220.076 109.545 217.986 110.393C200.084 117.512 180.893 120.863 161.732 121.432C160.1 121.478 158.528 121.501 156.889 121.504C136.426 121.45 115.554 119.239 96.7911 110.87C94.6899 109.886 92.6534 108.848 90.7949 107.602Z", "M150.67 107.678C150.54 107.665 150.408 107.702 150.305 107.783C150.202 107.865 150.135 107.984 150.119 108.114C150.103 108.244 150.139 108.375 150.22 108.479C150.3 108.583 150.419 108.651 150.549 108.67C150.549 108.67 150.549 108.67 150.549 108.67C153.087 109.01 155.668 109.218 158.269 109.379C181.25 110.651 204.552 107.746 226.548 100.5C229.938 99.376 233.209 98.1348 236.486 96.7276C254.903 88.814 271.34 76.2724 283.471 60.4168C285.045 58.332 286.542 56.217 287.856 53.9941C287.921 53.8803 287.94 53.7456 287.908 53.6182C287.876 53.4908 287.796 53.3813 287.684 53.3136C287.573 53.2458 287.438 53.2251 287.311 53.2557C287.183 53.2862 287.072 53.3658 287.001 53.4755C287.001 53.4755 287.001 53.4755 287.001 53.4755C285.612 55.5303 284.004 57.5581 282.352 59.5218C269.573 74.5007 253.273 86.2401 235.302 93.9713C232.102 95.3453 228.912 96.5661 225.606 97.6826C204.025 104.923 181.155 108.344 158.322 108.041C155.744 107.99 153.156 107.893 150.67 107.678Z", "M143.6 82.6337C143.501 82.5485 143.373 82.503 143.242 82.5094C143.111 82.5157 142.988 82.573 142.899 82.6691C142.811 82.7652 142.764 82.8927 142.769 83.0238C142.774 83.155 142.83 83.2789 142.924 83.3702C142.924 83.3702 142.924 83.3702 142.924 83.3702C144.291 84.6688 145.763 85.8869 147.254 87.062C162.422 98.8156 180.787 106.424 199.919 108.856C204.024 109.375 208.165 109.649 212.32 109.671C223.272 109.714 234.157 108.073 244.595 105.086C246.433 104.553 248.235 103.989 250.016 103.333C250.137 103.286 250.238 103.196 250.296 103.078C250.353 102.96 250.362 102.826 250.32 102.702C250.279 102.579 250.19 102.477 250.073 102.418C249.956 102.359 249.821 102.348 249.696 102.385C249.696 102.385 249.696 102.385 249.696 102.385C247.928 102.88 246.091 103.308 244.248 103.705C233.75 105.921 223.021 107.039 212.363 106.79C208.316 106.69 204.291 106.385 200.296 105.879C181.69 103.506 163.665 96.6793 148.054 85.9813C146.525 84.9156 144.984 83.7864 143.6 82.6337Z", "M17.0191 30.4272C16.9626 30.309 16.863 30.216 16.74 30.1696C16.617 30.1232 16.481 30.1269 16.3615 30.1802C16.242 30.2335 16.1483 30.3322 16.1007 30.4548C16.0531 30.5774 16.0557 30.7136 16.1059 30.8346C16.1059 30.8346 16.1059 30.8346 16.1059 30.8346C17.1793 33.3075 18.4442 35.7274 19.7661 38.1056C30.986 57.9474 47.0062 74.9775 65.8996 87.8003C74.4076 93.5637 83.4558 98.4383 92.9533 102.395C107.605 108.486 122.643 113.707 137.987 117.73C140.587 118.403 143.254 119.064 145.881 119.618C146.01 119.644 146.144 119.621 146.255 119.55C146.366 119.479 146.445 119.368 146.474 119.24C146.503 119.113 146.48 118.978 146.411 118.867C146.341 118.755 146.23 118.675 146.103 118.643C146.103 118.643 146.103 118.643 146.103 118.643C143.546 117.976 140.909 117.201 138.356 116.422C123.269 111.78 108.483 106.155 94.0311 99.8665C84.7594 95.8235 75.9297 90.9709 67.5821 85.3165C49.0552 72.7343 32.9878 56.4706 20.9757 37.393C19.5633 35.1131 18.1833 32.7584 17.0191 30.4272Z", "M19.6752 66.1519C19.5521 66.107 19.4158 66.1104 19.2954 66.1635C19.175 66.2165 19.0805 66.3146 19.0326 66.4364C18.9847 66.5583 18.987 66.6944 19.039 66.8153C19.091 66.9362 19.1885 67.0315 19.3092 67.0825C19.3092 67.0825 19.3092 67.0825 19.3092 67.0825C21.7947 68.1094 24.3328 69.0568 26.8943 69.9759C49.8315 78.0783 73.7936 83.4556 98.0945 85.2923C114.627 86.5012 131.389 85.9769 147.697 82.7457C155.711 81.1674 163.636 77.7357 169.322 71.7088C171.208 69.6836 172.88 67.4396 173.96 64.8086C174.003 64.685 173.998 64.5487 173.944 64.4289C173.889 64.3091 173.79 64.2158 173.668 64.1692C173.545 64.1226 173.409 64.1266 173.289 64.1799C173.169 64.2333 173.074 64.3318 173.025 64.4531C173.025 64.4531 173.025 64.4531 173.025 64.4531C171.942 66.7618 170.213 68.9126 168.339 70.7426C162.668 76.2414 155.033 79.2238 147.288 80.516C131.135 83.2206 114.65 83.4934 98.3145 82.3004C74.3117 80.4856 50.4889 75.7035 27.331 68.6647C24.7485 67.8659 22.1689 67.0384 19.6752 66.1519Z", "M0.735094 30.2846C0.618989 30.2248 0.483729 30.2104 0.35767 30.2472C0.231624 30.284 0.125337 30.3685 0.0619283 30.4825C-0.00148068 30.5966 -0.0171058 30.7315 0.0182271 30.8579C0.0535465 30.9844 0.137162 31.0917 0.249281 31.1587C0.249281 31.1587 0.249281 31.1587 0.249281 31.1587C1.96567 32.1605 3.79098 33.1084 5.58915 34.003C23.0814 42.5489 42.1729 47.9518 61.7564 48.9205C71.477 49.3774 81.2504 48.6363 90.7488 46.4486C97.8532 44.8076 104.813 42.6407 111.59 40.0218C113.47 39.291 115.348 38.5271 117.186 37.6964C117.304 37.6417 117.399 37.5443 117.447 37.4225C117.496 37.3008 117.496 37.1653 117.445 37.0452C117.395 36.9251 117.299 36.8297 117.177 36.7793C117.056 36.7289 116.921 36.7282 116.799 36.7743C116.799 36.7743 116.799 36.7743 116.799 36.7743C114.949 37.4563 113.027 38.0938 111.124 38.6976C104.255 40.8647 97.2773 42.661 90.2355 44.0221C80.895 45.8209 71.3918 46.3688 61.8968 45.9238C42.7801 44.9766 23.9397 40.242 6.15844 32.7691C4.33527 31.9887 2.45896 31.1477 0.735094 30.2846Z", "M53.7521 19.2945C53.6386 19.2281 53.5033 19.2078 53.3753 19.2394C53.2472 19.2709 53.137 19.3516 53.0686 19.464C53.0003 19.5763 52.9793 19.7113 53.0101 19.8395C53.0409 19.9678 53.1211 20.0786 53.2323 20.1488C53.2323 20.1488 53.2323 20.1488 53.2323 20.1488C56.2925 22.0238 59.5093 23.7391 62.7476 25.3835C95.1257 41.4919 130.821 50.4459 166.927 52.4672C175.955 52.9586 185.011 52.9895 194.053 52.5541C214.247 51.5393 234.68 47.1938 252.093 36.583C255.212 34.6289 258.172 32.5655 260.846 29.9846C260.937 29.8899 260.988 29.7634 260.988 29.6316C260.987 29.4999 260.935 29.3739 260.842 29.2811C260.749 29.1883 260.623 29.136 260.492 29.1355C260.36 29.135 260.233 29.1866 260.139 29.2775C260.139 29.2775 260.139 29.2775 260.139 29.2775C257.513 31.6126 254.483 33.5698 251.368 35.3651C233.906 45.153 213.818 48.9268 193.932 49.7079C184.978 50.0386 176.022 49.9577 167.09 49.4716C131.375 47.4668 95.9885 39.1826 63.3381 24.171C60.0786 22.6401 56.8088 21.0261 53.7521 19.2945Z", "M180.612 65.5907C180.484 65.5637 180.35 65.5853 180.238 65.6539C180.126 65.7224 180.046 65.8317 180.015 65.9583C179.983 66.0849 180.004 66.2191 180.071 66.3318C180.138 66.4445 180.247 66.5261 180.372 66.5616C180.372 66.5616 180.372 66.5616 180.372 66.5616C182.277 67.0747 184.311 67.494 186.28 67.855C204.277 71.0282 223.272 70.2785 240.798 64.2609C247.514 61.9416 253.932 58.837 259.875 54.9231C269.206 48.9017 276.57 39.2896 278.567 28.3155C278.934 26.3075 279.165 24.2723 279.08 22.2018C279.071 22.0716 279.013 21.9488 278.916 21.8604C278.819 21.772 278.691 21.7253 278.561 21.7305C278.431 21.7357 278.308 21.7925 278.218 21.8884C278.129 21.9842 278.08 22.1113 278.081 22.2418C278.081 22.2418 278.081 22.2418 278.081 22.2418C278.03 24.1293 277.684 26.131 277.216 28.0216C274.639 38.4366 267.373 47.0815 258.388 52.6068C252.549 56.2572 246.324 59.1781 239.818 61.4254C222.859 67.2468 204.43 68.5617 186.486 66.4938C184.531 66.2557 182.477 65.959 180.612 65.5907Z", "M180.807 35.0599C180.703 34.9813 180.572 34.9439 180.442 34.9583C180.312 34.9728 180.193 35.0375 180.11 35.1387C180.028 35.2399 179.99 35.3698 180.002 35.5004C180.015 35.6309 180.079 35.751 180.177 35.8366C180.177 35.8366 180.177 35.8366 180.177 35.8366C181.713 37.1149 183.321 38.2237 184.965 39.2854C199.864 48.7319 217.809 53.1315 235.44 52.9192C239.518 52.8738 243.596 52.589 247.664 52.0778C261.26 50.395 274.87 45.0908 284.503 35.1252C285.854 33.7024 287.147 32.1983 288.232 30.4951C288.299 30.3829 288.321 30.2489 288.292 30.121C288.263 29.993 288.186 29.8818 288.076 29.8116C287.966 29.7413 287.833 29.7174 287.704 29.7447C287.576 29.7721 287.464 29.8487 287.39 29.9561C287.39 29.9561 287.39 29.9561 287.39 29.9561C286.294 31.4399 284.918 32.8604 283.536 34.1424C273.623 43.192 260.483 47.7274 247.32 49.1835C243.346 49.6263 239.375 49.8752 235.407 49.9194C218.259 50.1125 200.846 46.4362 185.675 38.101C184.01 37.1681 182.335 36.1631 180.807 35.0599Z"];
  const logo = (cls) => `<svg class="${cls || "logo"}" viewBox="0 0 295 132" fill="currentColor" role="img" aria-label="Poranjae" xmlns="http://www.w3.org/2000/svg">${LOGO_PATHS.map((d) => `<path d="${d}"/>`).join("")}</svg>`;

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
    top.innerHTML = `<a class="topbar__name" href="index.html">Poranjae</a>
      <a class="topbar__logo" href="index.html" aria-label="Poranjae — ${t("Home")}">${logo("logo")}</a>
      <button class="topbar__menu" aria-expanded="false" aria-controls="site-menu">${t("Menu")}</button>`;
    const menu = document.createElement("nav");
    menu.className = "menu"; menu.id = "site-menu"; menu.setAttribute("aria-label", "Site");
    const links = [["index.html", "Home"], ["about.html", "About"], ["gallery.html", "Gallery"], ["booking.html", "Book Your Stay"], ["manage.html", "Manage Reservation"]];
    const curs = Object.keys(C.displayCurrencies || { KRW: 1 });
    menu.innerHTML = `<button class="menu__close">${t("Close")}</button>` +
      `<div class="menu__logo">${logo("logo")}</div>` +
      links.map(([h, x]) => `<a class="menu__link" href="${h}"${h === current ? ' aria-current="page"' : ""}>${t(x)}</a>`).join("") +
      `<div class="menu__prefs">
        <div class="menu__pref"><span>${t("Language")}</span><div class="menu__seg" role="group" aria-label="${t("Language")}">${LANGS.map((l) =>
          `<button type="button" data-lang="${l.code}" aria-pressed="${l.code === lang}">${l.label}</button>`).join("")}</div></div>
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
    menu.querySelectorAll("[data-lang]").forEach((b) => b.addEventListener("click", () => {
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
  const HEADINGS = ".about-hero h1, .about-section h2, .split h2, .rail__head h2, .band h2, .cta-band h2";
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
    const heroText = document.querySelector(".about-hero, .inner__head");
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
      <div><div class="footer__brand">${logo("logo")}</div><div style="margin-top:12px">${t(C.contact.address)}</div></div>
      <div class="footer__nav"><a href="about.html">${t("About")}</a><a href="gallery.html">${t("Gallery")}</a><a href="booking.html">${t("Book")}</a><a href="manage.html">${t("Manage reservation")}</a></div>
      <div class="footer__contact">${contactHTML()}</div>
    </div>`;
    document.body.append(f);
  }

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  window.PJ = { C, D, money, moneyKRW, moneyBoth, t, lang, currency, translateDOM, rowLabel, extraGuestNote, logo, Store, quote, validateStay, refundFor, PAY_METHODS, payMethodsEnabled, chargeAmount, fmtCharge, icon, factsHTML, photoUrl, chrome, motion, slideshow, staticBg, footer, esc };
})();
