(function () {
  const { C, D, money, Store, quote, PAY_METHODS, chrome, staticBg, esc, RangeCalendar, Bookings, shuttleText } = window.PJ;
  chrome("host.html");
  staticBg(document.getElementById("bg"), C.photos[7]);

  const $ = (s, r = document) => r.querySelector(s);
  const AUTH = "poranjae.host";
  let house = "34", filter = "upcoming", blockCal = null, all = [];
  const token = () => sessionStorage.getItem(AUTH);

  /* ---------- sign in ---------- */
  const gate = $("#gate"), app = $("#app");
  gate.querySelector(".section-sub").textContent = Bookings.remote
    ? "Enter the HOST_TOKEN you set on the server."
    : "Demo mode: enter the host passcode from js/config.js.";
  const enter = () => { gate.hidden = true; app.hidden = false; boot(); };
  if (token()) enter();
  gate.addEventListener("submit", async (e) => {
    e.preventDefault();
    const pass = $("#pass").value;
    try {
      if (!(await Bookings.host.signIn(pass))) throw new Error("Incorrect passcode.");
      sessionStorage.setItem(AUTH, pass); enter();
    } catch (ex) {
      $("#pass").closest(".field").classList.add("has-error");
      gate.querySelector(".error").textContent = ex.message;
    }
  });
  $("#logout").addEventListener("click", () => { sessionStorage.removeItem(AUTH); location.reload(); });

  async function boot() {
    $("#sample").hidden = Bookings.remote; // samples are a demo-only convenience
    $("#house-seg").hidden = Object.keys(C.properties).length < 2;
    $("#house-seg").innerHTML = Object.values(C.properties).map((p) =>
      `<button type="button" data-h="${p.id}" aria-pressed="${p.id === house}">${p.name}${p.status !== "open" ? " · soon" : ""}</button>`).join("");
    $("#house-seg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-h]"); if (!b) return;
      house = b.dataset.h;
      $("#house-seg").querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b));
      renderAll();
    });
    $("#filter-seg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-f]"); if (!b) return;
      filter = b.dataset.f;
      $("#filter-seg").querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b));
      renderTable();
    });
    $("#csv").addEventListener("click", exportCSV);
    $("#sample").addEventListener("click", addSamples);
    $("#block-save").addEventListener("click", async () => {
      try {
        await Bookings.host.setBlocks(token(), house, [...blockCal.toggled]);
        flash("ok", "Closed dates saved. Guests can no longer book those nights.");
      } catch (ex) { flash("error", esc(ex.message)); }
    });
    $("#block-reset").addEventListener("click", renderBlocks);
    await reload();
  }

  async function reload() {
    try { all = await Bookings.host.list(token()); }
    catch (ex) {
      if (ex.status === 401) { sessionStorage.removeItem(AUTH); location.reload(); return; }
      flash("error", esc(ex.message)); all = [];
    }
    renderAll();
  }

  const flash = (kind, msg) => { $("#host-flash").innerHTML = `<div class="notice notice--${kind}">${msg}</div>`; setTimeout(() => ($("#host-flash").innerHTML = ""), 6000); };
  const list = () => all.filter((r) => r.property === house).sort((a, b) => a.checkIn.localeCompare(b.checkIn));
  const today = () => D.iso(D.today());
  const methodLabel = (id) => PAY_METHODS.find((m) => m.id === id)?.label || id;

  function renderAll() { renderStats(); renderTable(); renderBlocks(); renderSync(); renderReviews(); }

  /* ---------- reviews ---------- */
  const SOURCE = { airbnb: "Airbnb", google: "Google", website: "Website" };
  async function renderReviews(list) {
    const el = $("#rv-list");
    try { list = list || await Bookings.host.reviews(token()); } catch (ex) { el.innerHTML = `<p class="section-sub">${esc(ex.message)}</p>`; return; }
    if (!list.length) { el.innerHTML = `<p class="section-sub" style="margin-top:18px">No reviews yet.</p>`; return; }
    const order = { pending: 0, published: 1, hidden: 2 };
    el.innerHTML = `<ul class="rv-admin">${list.slice().sort((a, b) => (order[a.status] - order[b.status]) || String(b.createdAt).localeCompare(String(a.createdAt))).map((r) => `
      <li class="rv-admin__item is-${r.status}">
        <div class="rv-admin__meta"><span class="status-pill status-pill--${r.status === "published" ? "confirmed" : r.status === "pending" ? "pending" : "cancelled"}">${r.status}</span>
          <b>${"★".repeat(r.rating)}${"☆".repeat(5 - r.rating)}</b> ${esc(r.name)}${r.from ? ` · ${esc(r.from)}` : ""} · ${SOURCE[r.source] || esc(r.source)}${r.date ? ` · ${esc(r.date)}` : ""}${r.code ? ` · ${esc(r.code)}` : ""}</div>
        <p>${esc(r.text)}</p>
        <div class="rv-admin__actions">
          ${r.status !== "published" ? `<button class="mini-btn" data-rv="publish" data-id="${esc(r.id)}">Publish</button>` : `<button class="mini-btn" data-rv="hide" data-id="${esc(r.id)}">Hide</button>`}
          <button class="mini-btn" data-rv="delete" data-id="${esc(r.id)}">Delete</button>
        </div>
      </li>`).join("")}</ul>`;
    el.querySelectorAll("[data-rv]").forEach((b) => b.addEventListener("click", async () => {
      if (b.dataset.rv === "delete" && !confirm("Delete this review for good?")) return;
      try { renderReviews(await Bookings.host.review(token(), b.dataset.rv, b.dataset.id)); } catch (ex) { flash("error", esc(ex.message)); }
    }));
  }
  const rvForm = $("#rv-add");
  $("#rv-add-open").addEventListener("click", () => { rvForm.hidden = false; rvForm.elements.date.value = D.iso(D.today()).slice(0, 7); rvForm.elements.name.focus(); });
  $("#rv-add-cancel").addEventListener("click", () => { rvForm.hidden = true; });
  rvForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(rvForm));
    if (!f.name.trim() || !f.text.trim()) return flash("error", "Add the guest's name and the review text.");
    try {
      const list = await Bookings.host.review(token(), "add", null, { source: f.source, rating: Number(f.rating), name: f.name.trim(), from: f.from.trim(), date: f.date, lang: f.lang, text: f.text.trim() });
      rvForm.reset(); rvForm.hidden = true; renderReviews(list);
      flash("ok", "Review added and published.");
    } catch (ex) { flash("error", esc(ex.message)); }
  });

  /* Airbnb calendar sync: status, "check now", and this site's link for Airbnb */
  function renderSync() {
    const box = $("#sync"), cal = Bookings._calendar;
    if (!cal) {
      box.innerHTML = `<h3>Airbnb calendar</h3><p class="section-sub">Airbnb sync and the calendar link for Airbnb run on the booking server. They appear here once the server is live.</p>`;
      return;
    }
    const s = (cal.sync || {})[house], url = (cal.exportUrls || {})[house];
    const ago = (iso) => { if (!iso) return "never"; const m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
    box.innerHTML = `<h3>Airbnb calendar</h3>
      ${s ? `<p class="sync__status ${s.ok ? "is-ok" : "is-bad"}">${s.ok ? `Synced ${ago(s.checkedAt)} · ${s.nights} night${s.nights === 1 ? "" : "s"} closed by Airbnb bookings` : `Last check failed (${esc(s.error || "unknown error")}) · using the result from ${ago(s.lastSuccessAt)}`}</p>
        <button class="mini-btn" type="button" id="sync-now">Check Airbnb now</button>`
        : `<p class="section-sub">No Airbnb calendar is connected for this house.</p>`}
      ${url ? `<h3 style="margin-top:22px">Link for Airbnb</h3>
        <p class="section-sub">In Airbnb: Calendar → Availability → Connect calendars → Import calendar. Paste this link so bookings made here close the same nights on Airbnb.</p>
        <div class="sync__link"><input readonly value="${esc(url)}" aria-label="Calendar link for Airbnb"><button class="mini-btn" type="button" id="sync-copy">Copy</button></div>` : ""}`;
    $("#sync-now")?.addEventListener("click", async (e) => {
      e.target.disabled = true; e.target.textContent = "Checking…";
      try { await Bookings.host.syncNow(token()); renderSync(); } catch (ex) { flash("error", esc(ex.message)); e.target.disabled = false; }
    });
    $("#sync-copy")?.addEventListener("click", (e) => {
      const input = box.querySelector("input"); input.select();
      navigator.clipboard?.writeText(input.value); e.target.textContent = "Copied";
    });
  }

  function renderStats() {
    const rs = list(), t = today();
    const live = rs.filter((r) => r.status === "confirmed");
    const upcoming = live.filter((r) => r.checkOut >= t);
    const next30 = new Set(); const end = D.iso(D.addDays(D.today(), 30));
    live.forEach((r) => D.nights(r.checkIn, r.checkOut).forEach((n) => { if (n >= t && n < end) next30.add(n); }));
    const revenue = rs.reduce((s, r) => s + (r.payment ? r.payment.amount - (r.payment.refunded || 0) : 0), 0);
    const nextArrival = upcoming.find((r) => r.checkIn >= t);
    $("#stats").innerHTML = [
      ["Upcoming stays", upcoming.length],
      ["Occupancy · next 30 days", Math.round((next30.size / 30) * 100) + "%"],
      ["Net revenue", money(revenue)],
      ["Next arrival", nextArrival ? D.fmtShort(nextArrival.checkIn) : "—"]
    ].map(([l, v]) => `<div class="stat"><span class="eyebrow">${l}</span><strong>${v}</strong></div>`).join("");
  }

  function renderTable() {
    const t = today();
    const rs = list().filter((r) =>
      filter === "all" ? true :
      filter === "cancelled" ? r.status === "cancelled" :
      filter === "past" ? r.status !== "cancelled" && r.checkOut < t :
      r.status !== "cancelled" && r.checkOut >= t);
    if (!rs.length) { $("#table").innerHTML = `<tr><td style="padding:30px 0;color:#777">No ${filter === "all" ? "" : filter + " "}reservations.</td></tr>`; return; }
    $("#table").innerHTML = `<thead><tr><th>Code</th><th>Guest</th><th>Dates</th><th>Guests</th><th>Paid</th><th>Status</th><th></th></tr></thead><tbody>` +
      rs.map((r) => `<tr class="${r.status === "cancelled" ? "is-cancelled" : ""}">
        <td class="code">${r.code}</td>
        <td>${esc(r.guest.firstName)} ${esc(r.guest.lastName)}<br><span style="color:#777">${esc(r.guest.email)}<br>${esc(r.guest.phone)}${r.guest.country ? " · " + esc(r.guest.country) : ""}</span></td>
        <td>${D.range(r.checkIn, r.checkOut)}<br><span style="color:#777">${r.nights} nights${r.guest.arrival ? " · arr. " + esc(r.guest.arrival) : ""}</span>${r.extras && r.extras.shuttle ? `<br><span class="shuttle-tag">Shuttle · ${esc(shuttleText(r.extras.shuttle))}</span>${r.extras.shuttle.note ? `<br><span style="color:#777">${esc(r.extras.shuttle.note)}</span>` : ""}` : ""}</td>
        <td>${r.guests.adults + r.guests.children}${r.guests.infants ? " +" + r.guests.infants : ""}</td>
        <td>${money(r.payment.amount)}${r.payment.refunded ? `<br><span style="color:#8a5a2b">−${money(r.payment.refunded)}</span>` : ""}<br><span style="color:#999">${r.payment.provider === "demo" ? "demo" : esc(methodLabel(r.payment.method))}</span></td>
        <td><span class="status-pill status-pill--${r.status}">${r.status}</span></td>
        <td style="white-space:nowrap">${r.status === "confirmed" && r.checkOut >= t ? `<button class="mini-btn" data-cancel="${r.code}">Cancel · full refund</button>` : ""}
          ${r.guest.requests ? `<details style="margin-top:6px"><summary style="cursor:pointer;color:#555">Requests</summary><div style="max-width:220px;white-space:normal">${esc(r.guest.requests)}</div></details>` : ""}</td>
      </tr>`).join("") + "</tbody>";
    $("#table").querySelectorAll("[data-cancel]").forEach((b) => b.addEventListener("click", () => hostCancel(b.dataset.cancel)));
  }

  async function hostCancel(code) {
    const r = all.find((x) => x.code === code);
    const due = r.payment.amount - (r.payment.refunded || 0);
    if (!confirm(`Cancel ${code} for ${r.guest.firstName} ${r.guest.lastName} and refund ${money(due)} in full?`)) return;
    try {
      await Bookings.host.cancel(token(), code);
      flash("ok", `${code} cancelled and ${money(due)} refunded.`);
      await reload();
    } catch (ex) { flash("error", esc(ex.message)); }
  }

  function renderBlocks() {
    const el = $("#block-cal");
    blockCal = new RangeCalendar(el.cloneNode(false), { mode: "toggle", property: house, toggled: Bookings.host.blocks(house) });
    el.replaceWith(blockCal.el); blockCal.el.id = "block-cal";
  }

  function exportCSV() {
    const cols = ["code", "status", "checkIn", "checkOut", "nights", "firstName", "lastName", "email", "phone", "country", "adults", "children", "infants", "arrival", "requests", "shuttleArrival", "shuttleDeparture", "shuttleNote", "paidKRW", "refundedKRW", "method", "provider", "paymentIds", "createdAt"];
    const rows = list().map((r) => [r.code, r.status, r.checkIn, r.checkOut, r.nights, r.guest.firstName, r.guest.lastName, r.guest.email, r.guest.phone, r.guest.country, r.guests.adults, r.guests.children, r.guests.infants, r.guest.arrival, r.guest.requests, r.extras?.shuttle?.arrival, r.extras?.shuttle?.departure, r.extras?.shuttle?.note, r.payment.amount, r.payment.refunded || 0, r.payment.method, r.payment.provider, (r.payment.charges || []).map((c) => c.paymentId).join(" ") || r.payment.transactionId, r.createdAt]);
    const csv = [cols, ...rows].map((row) => row.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" }));
    a.download = `poranjae-${house}-reservations-${today()}.csv`; a.click();
  }

  /* Demo only: sample data so the dashboard can be explored */
  async function addSamples() {
    if (house !== "34") return flash("warn", "Sample bookings are only added to Poranjae 34.");
    const people = [["Mina", "Park", "mina.park@example.com", "+82 10 5555 0101", "South Korea", "kakaopay"], ["James", "Carter", "j.carter@example.com", "+1 415 555 0142", "United States", "intl_card"], ["Yui", "Tanaka", "yui.t@example.com", "+81 90 5555 0199", "Japan", "intl_card"]];
    let start = D.addDays(D.today(), 9), added = 0;
    for (const [i, [fn, ln, email, phone, country, method]] of people.entries()) {
      const nights = [3, 5, 2][i];
      const ci = D.iso(start), co = D.iso(D.addDays(start, nights));
      start = D.addDays(start, nights + 4);
      if (D.nights(ci, co).some((n) => Store.unavailableNights("34").has(n))) continue;
      const q = quote("34", ci, co, 2 + i);
      Store.upsert({ code: Store.newCode(), property: "34", checkIn: ci, checkOut: co, nights: q.nights,
        guests: { adults: 2 + i, children: 0, infants: 0 },
        guest: { firstName: fn, lastName: ln, email, phone, country, arrival: "16:00 – 18:00", requests: i === 1 ? "Celebrating an anniversary." : "" },
        price: { rows: q.rows, total: q.total, vat: q.vat },
        payment: { status: "paid", provider: "demo", method, amount: q.total, transactionId: "DEMO-SAMPLE-" + i, refunded: 0, refunds: [] },
        status: "confirmed", createdAt: new Date().toISOString(), history: [{ at: new Date().toISOString(), what: "Sample booking" }] });
      added++;
    }
    flash(added ? "ok" : "warn", added ? `Added ${added} sample booking${added > 1 ? "s" : ""} (demo payments).` : "No room for samples on those dates.");
    await reload();
  }
})();
