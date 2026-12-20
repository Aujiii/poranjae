(function () {
  const { C, D, money, Store, quote, validateStay, refundFor, chrome, staticBg, footer, esc, RangeCalendar, Payment } = window.PJ;
  chrome("manage.html");
  footer();
  staticBg(document.getElementById("bg"), C.photos[3]);

  const $ = (s, r = document) => r.querySelector(s);
  const lookup = $("#lookup"), box = $("#res");
  const CHANGE_CUTOFF_DAYS = 7; // date changes allowed up to this many days before check-in
  let res = null;

  const busy = (on, msg) => { $("#processing-msg").textContent = msg || "Processing…"; $("#processing").classList.toggle("is-open", on); };

  lookup.addEventListener("submit", (e) => {
    e.preventDefault();
    const found = Store.find(lookup.elements.code.value, lookup.elements.email.value);
    if (!found) {
      $("#lookup-flash").innerHTML = `<div class="notice notice--error" role="alert">We couldn't find a reservation with that code and email. Check your confirmation email, or contact us at ${esc(C.contact.email)}.</div>`;
      return;
    }
    $("#lookup-flash").innerHTML = "";
    open(found);
  });

  function open(r, flash) {
    res = r; lookup.hidden = true; box.hidden = false;
    history.replaceState(null, "", `manage.html?code=${r.code}&email=${encodeURIComponent(r.guest.email)}`);
    render(flash);
  }

  function render(flash) {
    const p = C.properties[res.property];
    const g = res.guests;
    const daysOut = D.diffDays(D.iso(D.today()), res.checkIn);
    const upcoming = res.status === "confirmed" && daysOut >= 0;
    const canChange = upcoming && daysOut >= CHANGE_CUTOFF_DAYS;
    const rf = refundFor(res);
    const pay = res.payment;

    box.innerHTML = `
      ${flash ? `<div class="notice notice--${flash.kind}" role="status">${flash.msg}</div>` : ""}
      <div class="res-head">
        <div>
          <span class="eyebrow">Reservation ${res.code}</span>
          <h2>${p.name}</h2>
          <span class="status-pill status-pill--${res.status}">${res.status}</span>
          <span class="status-pill status-pill--${pay.status}" style="margin-left:6px">${pay.status.replace("_", " ")}</span>
        </div>
        <button type="button" class="link-back" id="other">Look up another booking</button>
      </div>
      <table class="details-table">
        <tr><th>Guest</th><td>${esc(res.guest.firstName)} ${esc(res.guest.lastName)} · ${esc(res.guest.email)}</td></tr>
        <tr><th>Check-in</th><td>${D.fmt(res.checkIn)} · from ${C.checkInTime}</td></tr>
        <tr><th>Check-out</th><td>${D.fmt(res.checkOut)} · by ${C.checkOutTime}</td></tr>
        <tr><th>Nights</th><td>${res.nights}</td></tr>
        <tr><th>Guests</th><td>${g.adults} adult${g.adults > 1 ? "s" : ""}${g.children ? `, ${g.children} child${g.children > 1 ? "ren" : ""}` : ""}${g.infants ? `, ${g.infants} infant${g.infants > 1 ? "s" : ""}` : ""}</td></tr>
        <tr><th>Phone</th><td>${esc(res.guest.phone)}</td></tr>
        <tr><th>Arrival</th><td>${esc(res.guest.arrival) || "Not set"}</td></tr>
        <tr><th>Requests</th><td>${esc(res.guest.requests) || "—"}</td></tr>
        <tr><th>Paid</th><td>${money(pay.amount)}${pay.refunded ? ` · refunded ${money(pay.refunded)}` : ""}${pay.provider === "demo" ? ' <span style="color:#999">(demo)</span>' : ""}</td></tr>
      </table>

      ${upcoming ? `<div class="res-actions">
        <button type="button" class="btn btn--sm" data-open="dates" ${canChange ? "" : "disabled title='Date changes close " + CHANGE_CUTOFF_DAYS + " days before check-in'"}>Change dates</button>
        <button type="button" class="btn btn--sm btn--ghost" data-open="details">Update details</button>
        <button type="button" class="btn btn--sm btn--ghost" data-open="cancel">Cancel reservation</button>
      </div>
      ${canChange ? "" : `<p class="section-sub" style="margin-top:14px">Date changes close ${CHANGE_CUTOFF_DAYS} days before check-in. Contact us at ${esc(C.contact.email)} if you need help.</p>`}` :
      res.status === "cancelled" ? `<p class="section-sub" style="margin-top:24px">This reservation was cancelled${res.cancelledAt ? " on " + D.fmt(res.cancelledAt.slice(0, 10)) : ""}.</p>` :
      `<p class="section-sub" style="margin-top:24px">This stay has passed. We hope to welcome you back.</p>`}

      <div class="drawer" data-drawer="dates" hidden>
        <h3 class="section-title" style="font-size:30px">Choose new dates</h3>
        <p class="section-sub">Your current nights stay held for you while you choose.</p>
        <div class="two-col"><div id="m-cal"></div><div id="m-diff" class="summary"></div></div>
        <div class="step-actions"><button type="button" class="link-back" data-close>Keep current dates</button><button type="button" class="btn btn--md" id="m-save-dates" disabled>Confirm new dates</button></div>
      </div>

      <form class="drawer" data-drawer="details" hidden novalidate>
        <h3 class="section-title" style="font-size:30px">Update details</h3>
        <div class="field-grid" style="margin-top:20px">
          <div class="field"><label>Phone</label><input name="phone" value="${esc(res.guest.phone)}" required></div>
          <div class="field"><label>Estimated arrival</label><select name="arrival">${["", "15:00 – 16:00", "16:00 – 18:00", "18:00 – 20:00", "20:00 – 22:00", "After 22:00"].map((o) => `<option value="${o}" ${o === res.guest.arrival ? "selected" : ""}>${o || "Not sure yet"}</option>`).join("")}</select></div>
          <div class="field field--full"><label>Special requests</label><textarea name="requests">${esc(res.guest.requests)}</textarea></div>
        </div>
        <div class="step-actions"><button type="button" class="link-back" data-close>Discard</button><button class="btn btn--md" type="submit">Save</button></div>
      </form>

      <div class="drawer" data-drawer="cancel" hidden>
        <h3 class="section-title" style="font-size:30px">Cancel this reservation?</h3>
        <p class="section-sub" style="margin-bottom:16px">${rf.days} day${rf.days === 1 ? "" : "s"} until check-in · ${rf.rule.label.toLowerCase()}.</p>
        <div class="summary__rows" style="border-top:1px solid var(--line)">
          <div class="summary__row"><span>Paid</span><span>${money(pay.amount - (pay.refunded || 0))}</span></div>
          <div class="summary__row"><span>Refund (${Math.round(rf.rule.refund * 100)}%)</span><span>${money(rf.amount)}</span></div>
        </div>
        <p class="summary__note">Refunds go back to the original payment method and usually arrive within 3–7 business days.</p>
        <div class="step-actions"><button type="button" class="link-back" data-close>Keep reservation</button><button type="button" class="btn btn--md btn--danger" id="m-cancel">Cancel and refund ${money(rf.amount)}</button></div>
      </div>`;

    $("#other").addEventListener("click", () => { box.hidden = true; lookup.hidden = false; history.replaceState(null, "", "manage.html"); });
    box.querySelectorAll("[data-open]").forEach((b) => b.addEventListener("click", () => drawer(b.dataset.open)));
    box.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => drawer(null)));
    if (upcoming) wire();
  }

  function drawer(name) {
    box.querySelectorAll("[data-drawer]").forEach((d) => (d.hidden = d.dataset.drawer !== name));
    if (name) box.querySelector(`[data-drawer="${name}"]`).scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function wire() {
    /* --- change dates --- */
    let pick = { checkIn: res.checkIn, checkOut: res.checkOut };
    const diffEl = $("#m-diff"), save = $("#m-save-dates");
    const paidNet = () => res.payment.amount - (res.payment.refunded || 0);
    const showDiff = () => {
      const ok = pick.checkIn && pick.checkOut && !(pick.checkIn === res.checkIn && pick.checkOut === res.checkOut);
      if (!ok) { diffEl.innerHTML = `<p class="summary__meta">Currently ${D.range(res.checkIn, res.checkOut)}.</p>`; save.disabled = true; return; }
      const err = validateStay(res.property, pick.checkIn, pick.checkOut, res.code);
      const q = quote(res.property, pick.checkIn, pick.checkOut, res.guests.adults + res.guests.children);
      const delta = q.total - paidNet();
      diffEl.innerHTML = `<span class="eyebrow">New stay</span><h3 style="font-size:26px">${D.range(pick.checkIn, pick.checkOut)}</h3>
        <div class="summary__rows">${q.rows.map((r) => `<div class="summary__row"><span>${r.label}</span><span>${r.amount < 0 ? "−" : ""}${money(Math.abs(r.amount))}</span></div>`).join("")}</div>
        <div class="summary__row" style="padding-top:12px;font-family:var(--sans)"><span>New total</span><span>${money(q.total)}</span></div>
        <div class="summary__total"><span>${delta >= 0 ? "To pay" : "Refund"}</span><span>${money(Math.abs(delta))}</span></div>
        ${err ? `<p class="notice notice--error" style="margin-top:12px">${err}</p>` : ""}`;
      save.disabled = !!err;
      save.textContent = delta > 0 ? `Pay ${money(delta)} and confirm` : "Confirm new dates";
      save.dataset.delta = delta;
    };
    new RangeCalendar($("#m-cal"), {
      property: res.property, checkIn: res.checkIn, checkOut: res.checkOut, exceptCode: res.code,
      onChange(s) { pick = s; showDiff(); }
    });
    showDiff();

    save.addEventListener("click", async () => {
      const err = validateStay(res.property, pick.checkIn, pick.checkOut, res.code);
      if (err) return showDiff();
      const delta = Number(save.dataset.delta);
      const q = quote(res.property, pick.checkIn, pick.checkOut, res.guests.adults + res.guests.children);
      busy(true, delta > 0 ? "Processing payment…" : "Updating your stay…");
      try {
        if (delta > 0) {
          const extra = await Payment.charge({ amount: delta, method: res.payment.method, orderId: `${res.code}-C${Date.now().toString(36)}`, orderName: `Date change ${res.code}`, customer: { name: res.guest.firstName + " " + res.guest.lastName, email: res.guest.email, phone: res.guest.phone } });
          res.payment.amount += extra.amount;
          res.payment.charges = [...(res.payment.charges || []), extra];
        } else if (delta < 0) {
          const r = await Payment.refund({ amount: -delta, transactionId: res.payment.transactionId });
          res.payment.refunded = (res.payment.refunded || 0) + r.amount;
          res.payment.refunds = [...(res.payment.refunds || []), r];
          res.payment.status = "partially_refunded";
        }
        const from = D.range(res.checkIn, res.checkOut);
        Object.assign(res, { checkIn: pick.checkIn, checkOut: pick.checkOut, nights: q.nights, price: { rows: q.rows, total: q.total, vat: q.vat } });
        res.history.push({ at: new Date().toISOString(), what: `Dates changed from ${from} to ${D.range(res.checkIn, res.checkOut)}` });
        Store.upsert(res);
        render({ kind: "ok", msg: `Your dates are now ${D.range(res.checkIn, res.checkOut)}.${delta < 0 ? ` ${money(-delta)} is being refunded.` : ""}` });
      } catch (ex) {
        render({ kind: "error", msg: esc(ex.message) });
      } finally { busy(false); }
    });

    /* --- details --- */
    const form = box.querySelector('[data-drawer="details"]');
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const phone = form.elements.phone.value.trim();
      if (phone.replace(/\D/g, "").length < 7) { form.elements.phone.closest(".field").classList.add("has-error"); return; }
      Object.assign(res.guest, { phone, arrival: form.elements.arrival.value, requests: form.elements.requests.value.trim() });
      res.history.push({ at: new Date().toISOString(), what: "Guest details updated" });
      Store.upsert(res);
      render({ kind: "ok", msg: "Your details have been updated." });
    });

    /* --- cancel --- */
    $("#m-cancel").addEventListener("click", async () => {
      const rf = refundFor(res);
      busy(true, "Cancelling…");
      try {
        if (rf.amount > 0) {
          const r = await Payment.refund({ amount: rf.amount, transactionId: res.payment.transactionId });
          res.payment.refunded = (res.payment.refunded || 0) + r.amount;
          res.payment.refunds = [...(res.payment.refunds || []), r];
        }
        res.payment.status = res.payment.refunded >= res.payment.amount ? "refunded" : res.payment.refunded ? "partially_refunded" : "paid";
        res.status = "cancelled"; res.cancelledAt = new Date().toISOString();
        res.history.push({ at: res.cancelledAt, what: `Cancelled by guest · refund ${money(rf.amount)}` });
        Store.upsert(res);
        render({ kind: "ok", msg: `Your reservation is cancelled.${rf.amount ? ` ${money(rf.amount)} is on its way back to you.` : ""}` });
      } catch (ex) {
        render({ kind: "error", msg: esc(ex.message) });
      } finally { busy(false); }
    });
  }

  /* deep link from confirmation page */
  const q = new URLSearchParams(location.search);
  if (q.get("code")) {
    lookup.elements.code.value = q.get("code");
    lookup.elements.email.value = q.get("email") || "";
    const found = Store.find(q.get("code"), q.get("email"));
    if (found) open(found);
  }
})();
