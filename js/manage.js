(function () {
  const { C, D, t, money, moneyKRW, moneyBoth, rowLabel, extraGuestNote, quote, validateStay, refundFor, PAY_METHODS, chrome, staticBg, footer, esc, RangeCalendar, Bookings, ShuttleForm, shuttleText } = window.PJ;
  chrome("manage.html");
  footer();
  staticBg(document.getElementById("bg"), C.photos[3]);

  const $ = (s, r = document) => r.querySelector(s);
  const lookup = $("#lookup"), box = $("#res");
  const CUTOFF = C.changeCutoffDays ?? 7;
  let res = null;

  const busy = (on, msg) => { $("#processing-msg").textContent = msg || t("Processing…"); $("#processing").classList.toggle("is-open", on); };
  const lookupError = (msg) => { $("#lookup-flash").innerHTML = msg ? `<div class="notice notice--error" role="alert">${msg}</div>` : ""; };

  lookup.addEventListener("submit", async (e) => {
    e.preventDefault();
    busy(true, t("Finding your booking…"));
    try {
      const found = await Bookings.lookup(lookup.elements.code.value.trim().toUpperCase(), lookup.elements.email.value.trim());
      if (!found) throw new Error("not found");
      lookupError(""); await open(found);
    } catch (ex) {
      lookupError(ex.status && ex.status !== 404 ? esc(ex.message) : t("We couldn't find a reservation with that code and email. Check your confirmation email, or contact us at {email}.", { email: esc(C.contact.email) }));
    } finally { busy(false); }
  });

  async function open(r, flash) {
    res = r; lookup.hidden = true; box.hidden = false;
    history.replaceState(null, "", `manage.html?code=${r.code}&email=${encodeURIComponent(r.guest.email)}`);
    render(flash);
  }

  const methodLabel = (id) => t(PAY_METHODS.find((m) => m.id === id)?.label || id);
  const nightsText = (n) => t(n > 1 ? "{n} nights" : "{n} night", { n });

  function render(flash) {
    const p = C.properties[res.property];
    const g = res.guests;
    const daysOut = D.diffDays(D.iso(D.today()), res.checkIn);
    const upcoming = res.status === "confirmed" && daysOut >= 0;
    const canChange = upcoming && daysOut >= CUTOFF;
    const SH_CUTOFF = C.shuttle?.changeCutoffDays ?? 2;
    const canShuttle = upcoming && C.shuttle?.enabled && daysOut >= SH_CUTOFF;
    const sh = res.extras && res.extras.shuttle;
    const stayed = res.status === "confirmed" && daysOut <= 0;
    const rf = refundFor(res);
    const pay = res.payment;
    const net = pay.amount - (pay.refunded || 0);

    box.innerHTML = `
      ${flash ? `<div class="notice notice--${flash.kind}" role="status">${flash.msg}</div>` : ""}
      <div class="res-head">
        <div>
          <span class="eyebrow">${t("Reservation {code}", { code: res.code })}</span>
          <h2>${t(p.name)}</h2>
          <span class="status-pill status-pill--${res.status}">${t(res.status)}</span>
          <span class="status-pill status-pill--${pay.status}" style="margin-left:6px">${t(pay.status.replace("_", " "))}</span>
        </div>
        <button type="button" class="link-back" id="other">${t("Look up another booking")}</button>
      </div>
      <table class="details-table">
        <tr><th>${t("Guest")}</th><td>${esc(res.guest.firstName)} ${esc(res.guest.lastName)} · ${esc(res.guest.email)}</td></tr>
        <tr><th>${t("Check-in")}</th><td>${D.fmt(res.checkIn)} · ${t("from {time}", { time: C.checkInTime })}</td></tr>
        <tr><th>${t("Check-out")}</th><td>${D.fmt(res.checkOut)} · ${t("by {time}", { time: C.checkOutTime })}</td></tr>
        <tr><th>${t("Nights")}</th><td>${res.nights}</td></tr>
        <tr><th>${t("Guests")}</th><td>${t(g.adults > 1 ? "{n} adults" : "{n} adult", { n: g.adults })}${g.children ? ", " + t(g.children > 1 ? "{n} children" : "{n} child", { n: g.children }) : ""}${g.infants ? ", " + t(g.infants > 1 ? "{n} infants" : "{n} infant", { n: g.infants }) : ""}</td></tr>
        ${C.shuttle?.enabled || sh ? `<tr><th>${t("Shuttle")}</th><td>${sh ? shuttleText(sh) + (sh.note ? `<br><span style="color:#777">${esc(sh.note)}</span>` : "") : t("Not booked")}</td></tr>` : ""}
        <tr><th>${t("Phone")}</th><td>${esc(res.guest.phone)}</td></tr>
        <tr><th>${t("Arrival")}</th><td>${esc(t(res.guest.arrival || "")) || t("Not set")}</td></tr>
        <tr><th>${t("Requests")}</th><td>${esc(res.guest.requests) || "—"}</td></tr>
        <tr><th>${t("Paid")}</th><td>${moneyBoth(pay.amount)} · ${pay.provider === "demo" ? `<span style="color:#999">${t("demo")}</span>` : esc(methodLabel(pay.method))}${pay.refunded ? ` · ${t("refunded {amount}", { amount: moneyKRW(pay.refunded) })}` : ""}</td></tr>
        ${(pay.charges || []).filter((c) => c.receiptUrl).map((c, i) => `<tr><th>${t("Receipt")}${pay.charges.length > 1 ? " " + (i + 1) : ""}</th><td><a href="${esc(c.receiptUrl)}" target="_blank" rel="noopener">${t("View receipt")}</a></td></tr>`).join("")}
      </table>

      ${upcoming ? `<div class="res-actions">
        <button type="button" class="btn btn--sm" data-open="dates" ${canChange ? "" : "disabled"}>${t("Change dates")}</button>
        ${C.shuttle?.enabled ? `<button type="button" class="btn btn--sm btn--ghost" data-open="shuttle" ${canShuttle ? "" : "disabled"}>${sh ? t("Change shuttle") : t("Add shuttle")}</button>` : ""}
        <button type="button" class="btn btn--sm btn--ghost" data-open="details">${t("Update details")}</button>
        <button type="button" class="btn btn--sm btn--ghost" data-open="cancel">${t("Cancel reservation")}</button>
      </div>
      ${canChange ? "" : `<p class="section-sub" style="margin-top:14px">${t("Date changes close {n} days before check-in. Contact us at {email} if you need help.", { n: CUTOFF, email: esc(C.contact.email) })}</p>`}
      ${canChange || canShuttle || !C.shuttle?.enabled ? "" : `<p class="section-sub" style="margin-top:6px">${t("The shuttle can be changed online until {n} days before check-in.", { n: SH_CUTOFF })}</p>`}` :
      res.status === "cancelled" ? `<p class="section-sub" style="margin-top:24px">${res.cancelledAt ? t("This reservation was cancelled on {date}.", { date: D.fmt(res.cancelledAt.slice(0, 10)) }) : t("This reservation was cancelled.")}</p>` :
      `<p class="section-sub" style="margin-top:24px">${t("This stay has passed. We hope to welcome you back.")}</p>`}

      ${stayed ? `<section class="review-box" id="review-box"></section>` : ""}

      <div class="drawer" data-drawer="shuttle" hidden>
        <h3 class="section-title" style="font-size:30px">${sh ? t("Change your shuttle") : t("Add a shuttle")}</h3>
        <div class="two-col"><div class="shuttle" id="m-shuttle"></div><div id="m-sdiff" class="summary"></div></div>
        <div class="step-actions"><button type="button" class="link-back" data-close>${t("Keep as it is")}</button><button type="button" class="btn btn--md" id="m-save-shuttle" disabled>${t("Confirm")}</button></div>
      </div>

      <div class="drawer" data-drawer="dates" hidden>
        <h3 class="section-title" style="font-size:30px">${t("Choose new dates")}</h3>
        <p class="section-sub">${t("Your current nights stay held for you while you choose. Any extra cost is paid with {method}.", { method: esc(methodLabel(pay.method)) })}</p>
        <div class="two-col"><div id="m-cal"></div><div id="m-diff" class="summary"></div></div>
        <div class="step-actions"><button type="button" class="link-back" data-close>${t("Keep current dates")}</button><button type="button" class="btn btn--md" id="m-save-dates" disabled>${t("Confirm new dates")}</button></div>
      </div>

      <form class="drawer" data-drawer="details" hidden novalidate>
        <h3 class="section-title" style="font-size:30px">${t("Update details")}</h3>
        <div class="field-grid" style="margin-top:20px">
          <div class="field"><label>${t("Phone")}</label><input name="phone" value="${esc(res.guest.phone)}" required></div>
          <div class="field"><label>${t("Estimated arrival")}</label><select name="arrival">${["", "15:00 – 16:00", "16:00 – 18:00", "18:00 – 20:00", "20:00 – 22:00", "After 22:00"].map((o) => `<option value="${o}" ${o === res.guest.arrival ? "selected" : ""}>${t(o || "Not sure yet")}</option>`).join("")}</select></div>
          <div class="field field--full"><label>${t("Special requests")}</label><textarea name="requests">${esc(res.guest.requests)}</textarea></div>
        </div>
        <div class="step-actions"><button type="button" class="link-back" data-close>${t("Discard")}</button><button class="btn btn--md" type="submit">${t("Save")}</button></div>
      </form>

      <div class="drawer" data-drawer="cancel" hidden>
        <h3 class="section-title" style="font-size:30px">${t("Cancel this reservation?")}</h3>
        <p class="section-sub" style="margin-bottom:16px">${t(rf.days === 1 ? "{n} day until check-in" : "{n} days until check-in", { n: rf.days })} · ${t(rf.rule.label)}.</p>
        <div class="summary__rows" style="border-top:1px solid var(--line)">
          <div class="summary__row"><span>${t("Paid")}</span><span>${moneyKRW(net)}</span></div>
          <div class="summary__row"><span>${t("Refund ({pct}%)", { pct: Math.round(rf.rule.refund * 100) })}</span><span>${moneyKRW(rf.amount)}</span></div>
        </div>
        <p class="summary__note">${t("Refunds go back to the original payment method and usually arrive within 3–7 business days.")}${(pay.charges || []).some((c) => c.currency === "USD") ? " " + t("PayPal refunds are made in US dollars.") : ""}</p>
        <div class="step-actions"><button type="button" class="link-back" data-close>${t("Keep reservation")}</button><button type="button" class="btn btn--md btn--danger" id="m-cancel">${t("Cancel and refund {amount}", { amount: moneyKRW(rf.amount) })}</button></div>
      </div>`;

    $("#other").addEventListener("click", () => { box.hidden = true; lookup.hidden = false; history.replaceState(null, "", "manage.html"); });
    box.querySelectorAll("[data-open]").forEach((b) => b.addEventListener("click", () => drawer(b.dataset.open)));
    box.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => drawer(null)));
    if (upcoming) wire();
    if (stayed) reviewBox();
  }

  /* --- review, once the stay has begun --- */
  async function reviewBox() {
    const el = $("#review-box");
    let mine = null;
    try { mine = await Bookings.myReview(res); } catch { /* show the form anyway */ }
    if (mine && mine.status !== "hidden") {
      el.innerHTML = `<span class="eyebrow">${t("Your review")}</span><h3 class="section-title" style="font-size:30px">${t("Thank you for your kind words")}</h3>
        <p class="stars" aria-label="${mine.rating} / 5">${"★".repeat(mine.rating)}${"☆".repeat(5 - mine.rating)}</p><p class="review-box__text">${esc(mine.text)}</p>
        <p class="section-sub">${mine.status === "published" ? t("It's on our homepage now.") : t("We'll share it on our homepage shortly.")}</p>`;
      return;
    }
    let rating = 0;
    el.innerHTML = `<span class="eyebrow">${t("Your stay")}</span><h3 class="section-title" style="font-size:30px">${t("How was your stay?")}</h3>
      <p class="section-sub">${t("We'd love to hear about it. Your review helps other guests find us.")}</p>
      <form id="rv-form" novalidate>
        <div class="star-pick" role="radiogroup" aria-label="${t("Rating")}">${[1, 2, 3, 4, 5].map((n) => `<button type="button" role="radio" aria-checked="false" data-star="${n}" aria-label="${n} / 5">★</button>`).join("")}</div>
        <div class="field-grid" style="margin-top:16px">
          <div class="field field--full"><label for="rv-text">${t("Your review")}</label><textarea id="rv-text" maxlength="2000" required></textarea></div>
          <div class="field"><label for="rv-name">${t("Name to show")}</label><input id="rv-name" maxlength="60" value="${esc(res.guest.firstName)}"></div>
          <div class="field"><label for="rv-from">${t("Where you're from")} <span style="font-weight:400;color:#888">${t("(optional)")}</span></label><input id="rv-from" maxlength="60" value="${esc(res.guest.country && res.guest.country !== "Other" ? t(res.guest.country) : "")}"></div>
        </div>
        <p class="shuttle__err" id="rv-err" role="alert"></p>
        <div class="step-actions" style="justify-content:flex-start"><button class="btn btn--md" type="submit">${t("Send review")}</button></div>
      </form>`;
    const stars = [...el.querySelectorAll("[data-star]")];
    const paint = (n) => stars.forEach((b, i) => { b.classList.toggle("is-on", i < n); b.setAttribute("aria-checked", i + 1 === rating); });
    stars.forEach((b) => {
      b.addEventListener("click", () => { rating = Number(b.dataset.star); paint(rating); });
      b.addEventListener("mouseenter", () => paint(Number(b.dataset.star)));
    });
    el.querySelector(".star-pick").addEventListener("mouseleave", () => paint(rating));
    $("#rv-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const text = $("#rv-text").value.trim();
      if (!rating || text.length < 10) { $("#rv-err").textContent = !rating ? t("Choose a star rating.") : t("Please write a few words about your stay."); return; }
      busy(true, t("Sending…"));
      try {
        await Bookings.submitReview(res, { rating, text, name: $("#rv-name").value.trim() || res.guest.firstName, from: $("#rv-from").value.trim() });
        await reviewBox();
      } catch (ex) { $("#rv-err").textContent = ex.message; }
      finally { busy(false); }
    });
  }

  async function drawer(name) {
    box.querySelectorAll("[data-drawer]").forEach((d) => (d.hidden = d.dataset.drawer !== name));
    if (name === "dates") {
      // fresh availability (excluding this booking's own nights)
      try { await Bookings.loadAvailability(res.property, { code: res.code, email: res.guest.email }); window.__mcal?.refresh(); }
      catch (ex) { render({ kind: "error", msg: esc(ex.message) }); return; }
    }
    if (name) box.querySelector(`[data-drawer="${name}"]`).scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function wire() {
    /* --- change dates --- */
    let pick = { checkIn: res.checkIn, checkOut: res.checkOut };
    const diffEl = $("#m-diff"), save = $("#m-save-dates");
    const net = () => res.payment.amount - (res.payment.refunded || 0);
    const showDiff = () => {
      const changed = pick.checkIn && pick.checkOut && !(pick.checkIn === res.checkIn && pick.checkOut === res.checkOut);
      if (!changed) { diffEl.innerHTML = `<p class="summary__meta">${t("Currently {range}.", { range: D.range(res.checkIn, res.checkOut) })}</p>`; save.disabled = true; return; }
      const err = validateStay(res.property, pick.checkIn, pick.checkOut, res.code);
      const q = quote(res.property, pick.checkIn, pick.checkOut, res.guests.adults + res.guests.children, res.extras);
      const delta = q.total - net();
      diffEl.innerHTML = `<span class="eyebrow">${t("New stay")}</span><h3 style="font-size:26px">${D.range(pick.checkIn, pick.checkOut)}</h3>
        <div class="summary__rows">${q.rows.map((r) => `<div class="summary__row"><span>${rowLabel(r)}</span><span>${r.amount < 0 ? "−" : ""}${money(Math.abs(r.amount))}</span></div>`).join("")}</div>
        <div class="summary__row" style="padding-top:12px;font-family:var(--sans)"><span>${t("New total")}</span><span>${money(q.total)}</span></div>
        <div class="summary__total"><span>${delta >= 0 ? t("To pay") : t("Refund")}</span><span>${moneyBoth(Math.abs(delta))}</span></div>
        ${q.rows.some((r) => r.type === "extra") ? `<p class="summary__note">${extraGuestNote(C.properties[res.property])}</p>` : ""}
        ${err ? `<p class="notice notice--error" style="margin-top:12px">${err}</p>` : ""}`;
      save.disabled = !!err;
      save.textContent = delta > 0 ? t("Pay {amount} and confirm", { amount: moneyKRW(delta) }) : t("Confirm new dates");
    };
    window.__mcal = new RangeCalendar($("#m-cal"), {
      property: res.property, checkIn: res.checkIn, checkOut: res.checkOut, exceptCode: res.code,
      onChange(s) { pick = s; showDiff(); }
    });
    showDiff();

    save.addEventListener("click", async () => {
      busy(true, t("Updating your stay…"));
      try {
        const r = await Bookings.change(res, { checkIn: pick.checkIn, checkOut: pick.checkOut });
        res = r.booking;
        render({ kind: "ok", msg: t("Your dates are now {range}.", { range: D.range(res.checkIn, res.checkOut) }) + (r.refundedKrw ? " " + t("{amount} is being refunded.", { amount: moneyKRW(r.refundedKrw) }) : "") + (r.paidKrw ? " " + t("We received {amount}.", { amount: moneyKRW(r.paidKrw) }) : "") });
      } catch (ex) {
        render({ kind: "error", msg: esc(ex.message) });
      } finally { busy(false); }
    });

    /* --- shuttle --- */
    if ($("#m-shuttle")) {
      const sSave = $("#m-save-shuttle"), sDiff = $("#m-sdiff");
      const before = JSON.stringify((res.extras && res.extras.shuttle) || null);
      const showS = () => {
        const v = form.value(), q = quote(res.property, res.checkIn, res.checkOut, res.guests.adults + res.guests.children, { ...(res.extras || {}), shuttle: form.forQuote() });
        const changed = JSON.stringify(v) !== before || (form.forQuote().arrival === "--:--" || form.forQuote().departure === "--:--");
        const delta = q.total - net();
        const row = q.rows.find((r) => r.type === "shuttle");
        sDiff.innerHTML = `<span class="eyebrow">${t("Shuttle")}</span>
          <div class="summary__rows"><div class="summary__row"><span>${row ? rowLabel(row) : t("No shuttle")}</span><span>${money(row ? row.amount : 0)}</span></div></div>
          <div class="summary__row" style="padding-top:12px;font-family:var(--sans)"><span>${t("New total")}</span><span>${money(q.total)}</span></div>
          ${delta ? `<div class="summary__total"><span>${delta > 0 ? t("To pay") : t("Refund")}</span><span>${moneyBoth(Math.abs(delta))}</span></div>` : ""}`;
        sSave.disabled = !changed;
        sSave.textContent = delta > 0 ? t("Pay {amount} and confirm", { amount: moneyKRW(delta) }) : delta < 0 ? t("Confirm and refund {amount}", { amount: moneyKRW(-delta) }) : t("Confirm");
      };
      const form = new ShuttleForm($("#m-shuttle"), { value: res.extras && res.extras.shuttle, checkIn: res.checkIn, checkOut: res.checkOut, onChange: showS });
      showS();
      sSave.addEventListener("click", async () => {
        if (form.validate()) return;
        busy(true, t("Updating your stay…"));
        try {
          const r = await Bookings.change(res, { shuttle: form.value() });
          res = r.booking;
          render({ kind: "ok", msg: (res.extras && res.extras.shuttle ? t("Your shuttle is booked: {rides}.", { rides: shuttleText(res.extras.shuttle) }) : t("Your shuttle has been removed.")) + (r.refundedKrw ? " " + t("{amount} is being refunded.", { amount: moneyKRW(r.refundedKrw) }) : "") + (r.paidKrw ? " " + t("We received {amount}.", { amount: moneyKRW(r.paidKrw) }) : "") });
        } catch (ex) { render({ kind: "error", msg: esc(ex.message) }); }
        finally { busy(false); }
      });
    }

    /* --- details --- */
    const form = box.querySelector('[data-drawer="details"]');
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const phone = form.elements.phone.value.trim();
      if (phone.replace(/\D/g, "").length < 7) { form.elements.phone.closest(".field").classList.add("has-error"); return; }
      busy(true, t("Saving…"));
      try {
        res = await Bookings.updateDetails(res, { phone, arrival: form.elements.arrival.value, requests: form.elements.requests.value.trim() });
        render({ kind: "ok", msg: t("Your details have been updated.") });
      } catch (ex) { render({ kind: "error", msg: esc(ex.message) }); }
      finally { busy(false); }
    });

    /* --- cancel --- */
    $("#m-cancel").addEventListener("click", async () => {
      busy(true, t("Cancelling…"));
      try {
        const r = await Bookings.cancel(res);
        res = r.booking;
        render({ kind: "ok", msg: t("Your reservation is cancelled.") + (r.refundedKrw ? " " + t("{amount} is on its way back to you.", { amount: moneyKRW(r.refundedKrw) }) : "") });
      } catch (ex) {
        render({ kind: "error", msg: esc(ex.message) });
      } finally { busy(false); }
    });
  }

  /* ---------- boot ---------- */
  (async () => {
    const q = new URLSearchParams(location.search);
    // back from PortOne's payment page after paying for a date change (mobile)
    if (q.get("paymentId")) {
      busy(true, t("Confirming payment…"));
      try {
        const r = await Bookings.resumeRedirect();
        if (r) return open(r.booking, { kind: "ok", msg: t("Your dates are now {range}.", { range: D.range(r.booking.checkIn, r.booking.checkOut) }) });
      } catch (ex) { lookupError(esc(ex.message)); }
      finally { busy(false); }
    }
    if (q.get("code")) {
      lookup.elements.code.value = q.get("code");
      lookup.elements.email.value = q.get("email") || "";
      if (q.get("email")) lookup.requestSubmit();
    }
  })();
})();
