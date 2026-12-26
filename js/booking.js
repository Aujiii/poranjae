(function () {
  const { C, D, t, money, moneyKRW, moneyBoth, currency, rowLabel, extraGuestNote, translateDOM, quote, validateStay, chargeAmount, fmtCharge, PAY_METHODS, icon, chrome, staticBg, footer, esc, RangeCalendar, Bookings, ShuttleForm, shuttleText, stayIcs, googleCalUrl } = window.PJ;
  chrome("booking.html");
  footer();

  const DRAFT_KEY = "poranjae.bookingDraft";
  const params = new URLSearchParams(location.search);
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const flash = $("#flash");

  /* ---------- State ---------- */
  const saved = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || "null");
  let requested = params.get("house") || saved?.prop || "34";
  const state = Object.assign({
    prop: "34", checkIn: null, checkOut: null,
    guests: { adults: 2, children: 0, infants: 0 },
    guest: {}, method: "card", step: 1, shuttle: null
  }, saved || {});
  state.prop = C.properties[requested]?.status === "open" ? requested : "34";
  if (params.get("in")) { state.checkIn = params.get("in"); state.checkOut = params.get("out") || null; }
  if (state.checkIn && (!D.parse(state.checkIn) || D.parse(state.checkIn) < D.today())) state.checkIn = state.checkOut = null;
  const saveDraft = () => { if (state.step !== 4) sessionStorage.setItem(DRAFT_KEY, JSON.stringify(state)); };
  const p = () => C.properties[state.prop];
  const guestCount = () => state.guests.adults + state.guests.children;

  staticBg($("#bg"), p().photo);
  $("#head-sub").textContent = `${t(p().name)} · ${t("Jongno, Seoul")}`;
  $("[data-ci]").textContent = C.checkInTime; $("[data-co]").textContent = C.checkOutTime;

  if (requested !== state.prop && C.properties[requested]) {
    note(t("{name} isn't open for booking yet — here's {open}.", { name: t(C.properties[requested]?.name || "That house"), open: t(p().name) }), "warn");
  }

  function note(msg, kind) { flash.innerHTML = msg ? `<div class="notice notice--${kind || "error"}" role="alert">${msg}</div>` : ""; }

  /* ---------- Steps ---------- */
  function go(n) {
    state.step = n; saveDraft();
    $$(".step").forEach((s) => (s.hidden = Number(s.dataset.step) !== n));
    $$("#steps li").forEach((li) => {
      const k = Number(li.dataset.step);
      li.classList.toggle("is-current", k === n); li.classList.toggle("is-done", k < n);
      if (k === n) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current");
    });
    if (n === 3) renderPayment();
    renderSummary();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  $$("[data-back]").forEach((b) => b.addEventListener("click", () => { note(""); go(Number(b.dataset.back)); }));

  /* ---------- Step 1 ---------- */
  let shuttle = null;
  const cal = new RangeCalendar($("#cal"), {
    property: state.prop, checkIn: state.checkIn, checkOut: state.checkOut,
    onChange(s) { state.checkIn = s.checkIn; state.checkOut = s.checkOut; note(""); saveDraft(); shuttle?.setDates(s.checkIn, s.checkOut); renderSummary(); }
  });

  /* Shuttle (optional) */
  const shuttleEl = $("#shuttle");
  shuttle = C.shuttle?.enabled ? new ShuttleForm(shuttleEl, {
    checkIn: state.checkIn, checkOut: state.checkOut,
    onChange(ui) { state.shuttle = ui; saveDraft(); renderSummary(); }
  }) : null;
  if (shuttle && state.shuttle) shuttle.setState(state.shuttle);
  if (!shuttle) shuttleEl.remove();
  const extras = () => ({ shuttle: shuttle ? shuttle.forQuote() : null });
  // If the incoming dates are no longer valid, clear them quietly
  if (state.checkIn && state.checkOut && validateStay(state.prop, state.checkIn, state.checkOut)) { cal.clear(); }

  const GUEST_TYPES = [
    ["adults", t("Adults"), t("Ages 13+"), 1],
    ["children", t("Children"), t("Ages 2–12"), 0],
    ["infants", t("Infants"), t("Under 2 · free"), 0]
  ];
  function renderGuests() {
    const max = p().maxGuests;
    $("#guests").innerHTML = GUEST_TYPES.map(([k, label, sub, min]) => {
      const v = state.guests[k];
      const canAdd = k === "infants" ? v < 2 : guestCount() < max;
      return `<div class="counter"><div class="counter__label">${label}<small>${sub}</small></div>
        <div class="counter__ctrl"><button type="button" data-g="${k}" data-d="-1" aria-label="${t("Fewer")} ${label}" ${v <= min ? "disabled" : ""}>−</button>
        <output>${v}</output><button type="button" data-g="${k}" data-d="1" aria-label="${t("More")} ${label}" ${canAdd ? "" : "disabled"}>+</button></div></div>`;
    }).join("");
    const n = guestCount(), base = p().baseGuests;
    $("#guest-note").innerHTML = `${t("Up to {base} guests are included.", { base })} <b>${t("Up to {max} with an extra charge*", { max })}</b>` +
      (n > base ? `<span class="guest-extra">${t(n - base > 1 ? "{n} extra guests*" : "{n} extra guest*", { n: n - base })} · +${money(p().extraGuestFee * (n - base))} ${t("per night")}</span>` : "") +
      `<small>${extraGuestNote(p())}</small>`;
  }
  $("#guests").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-g]"); if (!b) return;
    state.guests[b.dataset.g] += Number(b.dataset.d); saveDraft(); renderGuests(); renderSummary();
  });

  $('.step[data-step="1"]').addEventListener("submit", (e) => {
    e.preventDefault();
    const err = validateStay(state.prop, state.checkIn, state.checkOut);
    if (err) return note(err);
    if (shuttle && shuttle.validate()) return;
    note(""); go(2);
  });

  /* ---------- Step 2 ---------- */
  const f2 = $('.step[data-step="2"]');
  Object.entries(state.guest).forEach(([k, v]) => { const el = f2.elements[k]; if (el && el.type !== "checkbox") el.value = v; });
  f2.addEventListener("input", (e) => {
    if (e.target.name && e.target.type !== "checkbox") { state.guest[e.target.name] = e.target.value; saveDraft(); }
    e.target.closest(".field")?.classList.remove("has-error");
  });
  f2.addEventListener("submit", (e) => {
    e.preventDefault();
    let ok = true;
    const set = (name, msg) => {
      const el = f2.elements[name]; const field = el.closest(".field");
      if (field) { field.classList.toggle("has-error", !!msg); field.querySelector(".error").textContent = msg || ""; }
      else f2.querySelector(`[data-err="${name}"]`).textContent = msg || "";
      if (msg && ok) { el.focus(); ok = false; }
    };
    const v = (n) => f2.elements[n].value.trim();
    set("firstName", v("firstName") ? "" : t("Please enter your first name."));
    set("lastName", v("lastName") ? "" : t("Please enter your last name."));
    set("email", /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v("email")) ? "" : t("Please enter a valid email."));
    set("phone", v("phone").replace(/\D/g, "").length >= 7 ? "" : t("Please enter a phone number we can reach you on."));
    set("rules", f2.elements.rules.checked ? "" : t("Please confirm the house rules."));
    if (!ok) return;
    ["firstName", "lastName", "email", "phone", "country", "arrival", "requests"].forEach((k) => (state.guest[k] = v(k)));
    note(""); go(3);
  });

  /* ---------- Step 3 ---------- */
  const f3 = $('.step[data-step="3"]');
  const methods = Bookings.methods();
  if (!methods.some((m) => m.id === state.method)) state.method = methods[0]?.id;
  $("#demo-badge").hidden = Bookings.remote;
  const GROUPS = { domestic: [t("Korean payment methods"), "국내 결제"], international: [t("International guests"), t("Foreign cards & PayPal")] };
  $("#pay-groups").innerHTML = Object.entries(GROUPS).map(([g, [title, sub]]) => {
    const list = methods.filter((m) => m.group === g);
    if (!list.length) return "";
    return `<div class="pay-group"><div class="pay-group__head"><span>${title}</span><small>${sub}</small></div>
      <div class="pay-methods" role="radiogroup" aria-label="${title}">${list.map((m) =>
        `<div class="pay-method"><input type="radio" name="method" id="m-${m.id}" value="${m.id}"><label for="m-${m.id}">${t(m.label)}<small>${t(m.sub)}</small></label></div>`).join("")}</div></div>`;
  }).join("");
  f3.addEventListener("change", (e) => { if (e.target.name === "method") { state.method = e.target.value; saveDraft(); renderPayment(); } });

  function renderPayment() {
    const q = quote(state.prop, state.checkIn, state.checkOut, guestCount(), extras());
    const m = PAY_METHODS.find((x) => x.id === state.method) || methods[0];
    const charge = chargeAmount(q.total, m.channel);
    const foreign = charge.currency !== "KRW";
    f3.elements.method.value = m.id;
    $("#pay-title").textContent = t("Pay with {method}", { method: t(m.label) });
    $("#pay-copy").textContent = !Bookings.remote
      ? t("Demo mode is on, so pressing Pay simulates a successful payment and nothing is charged.")
      : m.group === "international"
        ? t(m.id === "paypal" ? "A secure PayPal window opens in English." : "A secure card window opens in English.") + " " + t("Your card details go straight to the payment provider and never touch this site.") + (foreign ? "" : " " + t("Your bank converts the won amount into your currency."))
        : `${m.sub} 결제창이 열립니다. ` + t("Your payment details go straight to the payment provider and never touch this site.");
    $("#pay-dl").innerHTML = `<dt>${t("Guest")}</dt><dd>${esc(state.guest.firstName)} ${esc(state.guest.lastName)}</dd>
      <dt>${t("Email")}</dt><dd>${esc(state.guest.email)}</dd><dt>${t("Amount")}</dt><dd>${moneyBoth(q.total)}${foreign ? ` · ${t("charged as {amount}", { amount: fmtCharge(charge) })}` : ""}</dd>`;
    $("#pay-amt-inline").textContent = foreign ? `${fmtCharge(charge)} (${moneyKRW(q.total)})` : moneyKRW(q.total);
    $("#pay-btn").textContent = t("Pay {amount}", { amount: fmtCharge(charge) });
  }

  f3.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = f3.querySelector('[data-err="policy"]');
    if (!f3.elements.policy.checked) { errEl.textContent = t("Please accept the cancellation policy."); return; }
    errEl.textContent = "";
    const err = validateStay(state.prop, state.checkIn, state.checkOut);
    if (err) { note(err + " " + t("Please choose new dates.")); return go(1); }

    const btn = $("#pay-btn"); btn.disabled = true;
    note("");
    $("#processing").classList.add("is-open");
    try {
      const booking = await Bookings.create({ prop: state.prop, checkIn: state.checkIn, checkOut: state.checkOut, guests: state.guests, guest: state.guest, method: state.method, extras: { shuttle: shuttle ? shuttle.value() : null } });
      confirmed(booking);
    } catch (ex) {
      if (ex.status === 409) { await refreshAvailability(); }
      note(esc(t(ex.message || "Payment failed. You have not been charged.")));
    } finally {
      $("#processing").classList.remove("is-open"); btn.disabled = false;
    }
  });

  let booking = null;
  function confirmed(b) {
    booking = b;
    note("");
    Object.assign(state, { prop: b.property, code: b.code, step: 4 });
    sessionStorage.removeItem(DRAFT_KEY);
    renderConfirm(b);
    go(4);
    history.replaceState(null, "", "booking.html?confirmed=" + b.code);
  }

  async function refreshAvailability() {
    try { await Bookings.loadAvailability(state.prop); cal.refresh(); }
    catch (ex) { note(esc(ex.message)); }
  }

  /* ---------- Step 4 ---------- */
  function renderConfirm(res) {
    const prop = C.properties[res.property];
    const g = res.guests, sh = res.extras && res.extras.shuttle;
    const manageUrl = new URL(`manage.html?code=${res.code}&email=${encodeURIComponent(res.guest.email)}`, location.href).href;
    const mail = `mailto:${C.contact.email}?subject=${encodeURIComponent(`${t("Reservation")} ${res.code}`)}`;
    $("#confirm").innerHTML = `
      <div class="confirm__mark">${icon.check}</div>
      <h2>${t("We can't wait to welcome you")}</h2>
      <p>${t("Thank you, {name}. Your stay at {house} is confirmed, and we're already looking forward to opening the gate for you on {date}.", { name: esc(res.guest.firstName), house: t(prop.name), date: D.fmt(res.checkIn, { weekday: "long", month: "long", day: "numeric" }) })}</p>
      <p>${t("We've sent a confirmation to {email} with your reservation code and a link to manage your booking. If there's anything we can do to make your stay special, just send us a message.", { email: `<b>${esc(res.guest.email)}</b>` })}</p>
      <div class="code-chip">${res.code}</div>
      <table class="details-table">
        <tr><th>${t("Check-in")}</th><td>${D.fmt(res.checkIn)} · ${t("from {time}", { time: C.checkInTime })}</td></tr>
        <tr><th>${t("Check-out")}</th><td>${D.fmt(res.checkOut)} · ${t("by {time}", { time: C.checkOutTime })}</td></tr>
        <tr><th>${t("Guests")}</th><td>${guestsText(g)}</td></tr>
        ${sh ? `<tr><th>${t("Shuttle")}</th><td>${shuttleText(sh)}${sh.note ? `<br><span style="color:#777">${esc(sh.note)}</span>` : ""}</td></tr>` : ""}
        <tr><th>${t("Paid")}</th><td>${moneyBoth(res.payment.amount)} · ${res.payment.provider === "demo" ? t("demo payment") : t(PAY_METHODS.find((m) => m.id === res.payment.method)?.label || res.payment.method)}</td></tr>
        <tr><th>${t("Reference")}</th><td style="font-size:13px;color:#666">${esc(res.payment.transactionId)}</td></tr>
      </table>
      <div class="confirm__actions">
        <a class="btn btn--md" href="${esc(manageUrl)}">${t("Manage Reservation")}</a>
        <a class="btn btn--md btn--ghost" href="${esc(mail)}">${t("Send us a message")}</a>
      </div>
      <div class="addcal">
        <span class="eyebrow">${t("Add to your calendar")}</span>
        <div class="addcal__links">
          <a class="mini-btn" href="${esc(googleCalUrl(res, manageUrl))}" target="_blank" rel="noopener">${t("Google Calendar")}</a>
          <button type="button" class="mini-btn" id="ics">${t("Apple / Outlook (.ics)")}</button>
        </div>
      </div>`;
    $("#ics").addEventListener("click", () => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([stayIcs(res, { manageUrl, sequence: Math.floor(Date.now() / 1000) })], { type: "text/calendar" }));
      a.download = `poranjae-${res.code}.ics`; a.click();
    });
  }

  /* ---------- Summary ---------- */
  function renderSummary() {
    const prop = p(); const g = guestCount();
    const head = `<span class="eyebrow">${t("Your reservation")}</span><h3>${t(prop.name)}</h3>`;
    if (state.step === 4) {
      const res = booking;
      $("#summary").innerHTML = head + `<p class="summary__meta">${D.range(res.checkIn, res.checkOut)} · ${nightsText(res.nights)}</p>
        <div class="summary__rows">${res.price.rows.map(row).join("")}</div>
        <div class="summary__total"><span>${t("Paid")}</span><span>${moneyKRW(res.payment.amount)}</span></div>
        <p class="summary__note">${t("Includes VAT of {amount}.", { amount: moneyKRW(res.price.vat) })}${extraNote(res.price.rows)}</p>`;
      return;
    }
    if (!state.checkIn || !state.checkOut) {
      $("#summary").innerHTML = head + `<p class="summary__meta">${t("{n} bedrooms", { n: prop.bedrooms })} · ${t("{n} bathrooms", { n: prop.bathrooms })} · ${t("{base} guests (up to {max}*)", { base: prop.baseGuests, max: prop.maxGuests })}</p>
        <div class="summary__empty">${t("Select your dates to see the total.")}<br><br>${t("From {price} / night · minimum {n} nights.", { price: `<b>${money(prop.nightly)}</b>`, n: prop.minNights })}</div>` + policy();
      return;
    }
    const q = quote(state.prop, state.checkIn, state.checkOut, g, extras());
    $("#summary").innerHTML = head + `
      <p class="summary__meta">${D.range(state.checkIn, state.checkOut)} · ${nightsText(q.nights)}<br>${t(g > 1 ? "{n} guests" : "{n} guest", { n: g })}${state.guests.infants ? ` + ${t(state.guests.infants > 1 ? "{n} infants" : "{n} infant", { n: state.guests.infants })}` : ""}</p>
      <div class="summary__rows">${q.rows.map(row).join("")}</div>
      <div class="summary__total"><span>${t("Total")}</span><span>${money(q.total)}</span></div>
      ${currency !== "KRW" ? `<p class="summary__note summary__krw">${t("Charged in Korean won: {amount}. Other currencies are estimates.", { amount: `<b>${moneyKRW(q.total)}</b>` })}</p>` : ""}
      <p class="summary__note">${t("Includes VAT of {amount}. No hidden fees.", { amount: money(q.vat) })}${extraNote(q.rows)}</p>` + policy();
  }
  const row = (r) => `<div class="summary__row${r.discount ? " is-discount" : ""}"><span>${rowLabel(r)}</span><span>${r.amount < 0 ? "−" : ""}${money(Math.abs(r.amount))}</span></div>`;
  const policy = () => `<div class="summary__policy"><b>${t("Cancellation")}</b><br>${C.cancellation.map((c) => t(c.label)).join("<br>")}</div>`;
  const extraNote = (rows) => rows.some((r) => r.type === "extra" || /^Extra guest/.test(r.label || "")) ? `<br>${extraGuestNote(p())}` : "";
  const nightsText = (n) => t(n > 1 ? "{n} nights" : "{n} night", { n });
  function guestsText(g) {
    return t(g.adults > 1 ? "{n} adults" : "{n} adult", { n: g.adults }) +
      (g.children ? ", " + t(g.children > 1 ? "{n} children" : "{n} child", { n: g.children }) : "") +
      (g.infants ? ", " + t(g.infants > 1 ? "{n} infants" : "{n} infant", { n: g.infants }) : "");
  }

  /* ---------- Boot ---------- */
  renderGuests();

  const last = params.get("confirmed") && Bookings.last(params.get("confirmed"));
  if (last) {
    confirmed(last);
  } else {
    const step = state.step && state.step < 4 ? state.step : 1;
    go(validateStay(state.prop, state.checkIn, state.checkOut) ? 1 : step);
    refreshAvailability();
    // back from PortOne's payment page (mobile)
    if (new URLSearchParams(location.search).get("paymentId")) {
      $("#processing").classList.add("is-open");
      Bookings.resumeRedirect()
        .then((r) => r && confirmed(r.booking))
        .catch((ex) => { note(esc(ex.message)); go(3); })
        .finally(() => $("#processing").classList.remove("is-open"));
    }
  }
})();
