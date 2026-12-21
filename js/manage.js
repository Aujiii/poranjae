(function () {
  const { C, D, t, money, moneyKRW, moneyBoth, rowLabel, extraGuestNote, quote, validateStay, refundFor, PAY_METHODS, chrome, staticBg, footer, esc, RangeCalendar, Bookings } = window.PJ;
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
        <tr><th>${t("Phone")}</th><td>${esc(res.guest.phone)}</td></tr>
        <tr><th>${t("Arrival")}</th><td>${esc(t(res.guest.arrival || "")) || t("Not set")}</td></tr>
        <tr><th>${t("Requests")}</th><td>${esc(res.guest.requests) || "—"}</td></tr>
        <tr><th>${t("Paid")}</th><td>${moneyBoth(pay.amount)} · ${pay.provider === "demo" ? `<span style="color:#999">${t("demo")}</span>` : esc(methodLabel(pay.method))}${pay.refunded ? ` · ${t("refunded {amount}", { amount: moneyKRW(pay.refunded) })}` : ""}</td></tr>
        ${(pay.charges || []).filter((c) => c.receiptUrl).map((c, i) => `<tr><th>${t("Receipt")}${pay.charges.length > 1 ? " " + (i + 1) : ""}</th><td><a href="${esc(c.receiptUrl)}" target="_blank" rel="noopener">${t("View receipt")}</a></td></tr>`).join("")}
      </table>

      ${upcoming ? `<div class="res-actions">
        <button type="button" class="btn btn--sm" data-open="dates" ${canChange ? "" : "disabled"}>${t("Change dates")}</button>
        <button type="button" class="btn btn--sm btn--ghost" data-open="details">${t("Update details")}</button>
        <button type="button" class="btn btn--sm btn--ghost" data-open="cancel">${t("Cancel reservation")}</button>
      </div>
      ${canChange ? "" : `<p class="section-sub" style="margin-top:14px">${t("Date changes close {n} days before check-in. Contact us at {email} if you need help.", { n: CUTOFF, email: esc(C.contact.email) })}</p>`}` :
      res.status === "cancelled" ? `<p class="section-sub" style="margin-top:24px">${res.cancelledAt ? t("This reservation was cancelled on {date}.", { date: D.fmt(res.cancelledAt.slice(0, 10)) }) : t("This reservation was cancelled.")}</p>` :
      `<p class="section-sub" style="margin-top:24px">${t("This stay has passed. We hope to welcome you back.")}</p>`}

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
      const q = quote(res.property, pick.checkIn, pick.checkOut, res.guests.adults + res.guests.children);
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
        const r = await Bookings.changeDates(res, pick.checkIn, pick.checkOut);
        res = r.booking;
        render({ kind: "ok", msg: t("Your dates are now {range}.", { range: D.range(res.checkIn, res.checkOut) }) + (r.refundedKrw ? " " + t("{amount} is being refunded.", { amount: moneyKRW(r.refundedKrw) }) : "") + (r.paidKrw ? " " + t("We received {amount}.", { amount: moneyKRW(r.paidKrw) }) : "") });
      } catch (ex) {
        render({ kind: "error", msg: esc(ex.message) });
      } finally { busy(false); }
    });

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
