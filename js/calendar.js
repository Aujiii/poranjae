/* ==========================================================
   RangeCalendar — single-month date picker.
   mode "range":  pick check-in → check-out, respecting availability.
   mode "toggle": click nights on/off (host page, closing dates).
   ========================================================== */
(function () {
  const { C, D, t, Store, icon } = window.PJ;
  const monthName = (y, m) => new Date(y, m, 1).toLocaleDateString(C.locale, { month: "long" });
  const DOW = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => t(d));

  class RangeCalendar {
    constructor(el, opts) {
      this.el = el;
      this.o = Object.assign({ mode: "range", property: "34", exceptCode: null, onChange() {}, hint: true }, opts);
      this.start = this.o.checkIn || null;
      this.end = this.o.checkOut || null;
      this.toggled = new Set(this.o.toggled || []);
      this.error = "";
      const today = D.today();
      this.minMonth = new Date(today.getFullYear(), today.getMonth(), 1);
      this.maxMonth = new Date(today.getFullYear(), today.getMonth() + C.bookingWindowMonths, 1);
      const first = this.start ? D.parse(this.start) : today;
      this.month = new Date(first.getFullYear(), first.getMonth(), 1);
      if (this.month < this.minMonth) this.month = new Date(this.minMonth);
      this.el.classList.add("cal");
      this.el.addEventListener("click", (e) => this.onClick(e));
      this.render();
    }

    setProperty(id) { this.o.property = id; this.start = this.end = null; this.error = ""; this.render(); this.emit(); }
    setDisabled(v) { this.el.classList.toggle("cal--disabled", v); }
    refresh() { this.render(); }
    clear() { this.start = this.end = null; this.error = ""; this.render(); this.emit(); }

    emit() { this.o.onChange({ checkIn: this.start, checkOut: this.end, toggled: [...this.toggled] }); }

    blockedSet() { return this.o.mode === "toggle" ? new Set() : Store.unavailableNights(this.o.property, this.o.exceptCode); }

    /** first unavailable night at/after the check-in → last possible checkout */
    maxCheckout(blocked) {
      if (!this.start || this.end) return null;
      const p = C.properties[this.o.property];
      let d = D.parse(this.start);
      for (let i = 0; i < p.maxNights; i++) {
        d = D.addDays(d, 1);
        if (blocked.has(D.iso(d))) return D.iso(d);
      }
      return D.iso(d);
    }

    render() {
      const blocked = this.blockedSet();
      const today = D.today();
      const y = this.month.getFullYear(), m = this.month.getMonth();
      const first = new Date(y, m, 1);
      const gridStart = D.addDays(first, -first.getDay());
      const maxOut = this.maxCheckout(blocked);
      const showYear = y !== today.getFullYear();

      let cells = "";
      for (let i = 0; i < 42; i++) {
        const d = D.addDays(gridStart, i); const iso = D.iso(d);
        const other = d.getMonth() !== m;
        const past = d < today;
        const cls = ["cal__day"];
        let selectable = false;
        if (other) cls.push("is-other");
        if (iso === D.iso(today)) cls.push("is-today");

        if (this.o.mode === "toggle") {
          if (past) cls.push("is-past"); else selectable = !other;
          if (this.toggled.has(iso)) cls.push("is-start", "is-end");
        } else {
          const choosingOut = this.start && !this.end;
          if (past) cls.push("is-past");
          else if (choosingOut && iso > this.start && iso <= maxOut) selectable = !other;
          else if (blocked.has(iso)) cls.push("is-unavailable");
          else selectable = !other;

          if (this.start && iso === this.start) cls.push("is-start");
          if (this.end && iso === this.end) cls.push("is-end");
          if (this.start && this.end && iso > this.start && iso < this.end) cls.push("is-in-range");
        }
        if (selectable) cls.push("is-selectable");
        cells += `<button type="button" class="${cls.join(" ")}" data-date="${iso}" ${selectable ? "" : 'tabindex="-1" aria-disabled="true"'} aria-label="${D.fmt(iso)}"><span>${d.getDate()}</span></button>`;
      }

      const prevOk = this.month > this.minMonth, nextOk = this.month < this.maxMonth;
      this.el.innerHTML = `
        <div class="cal__head">
          <button type="button" class="cal__nav" data-nav="-1" aria-label="${t("Previous month")}" ${prevOk ? "" : "disabled"}>${icon.chevL}</button>
          <div class="cal__title" aria-live="polite">${monthName(y, m)}${showYear ? `<small>${y}</small>` : ""}</div>
          <button type="button" class="cal__nav" data-nav="1" aria-label="${t("Next month")}" ${nextOk ? "" : "disabled"}>${icon.chevR}</button>
        </div>
        <div class="cal__grid">${DOW.map((d) => `<div class="cal__dow">${d}</div>`).join("")}${cells}</div>
        ${this.o.hint ? `<div class="cal__hint">${this.hint()}</div>` : ""}`;
    }

    hint() {
      if (this.o.mode === "toggle") return t(this.toggled.size === 1 ? "{n} night closed" : "{n} nights closed", { n: this.toggled.size });
      if (this.error) return `<span class="err">${this.error}</span>`;
      const p = C.properties[this.o.property];
      if (!this.start) return t("Select check-in · minimum {n} nights", { n: p.minNights });
      if (!this.end) return t("Check-in {date} · now select check-out", { date: `<strong>${D.fmtShort(this.start)}</strong>` });
      const n = D.diffDays(this.start, this.end);
      return `<strong>${D.fmtShort(this.start)} – ${D.fmtShort(this.end)}</strong> · ${t(n > 1 ? "{n} nights" : "{n} night", { n })}`;
    }

    onClick(e) {
      const nav = e.target.closest("[data-nav]");
      if (nav && !nav.disabled) {
        this.month = new Date(this.month.getFullYear(), this.month.getMonth() + Number(nav.dataset.nav), 1);
        return this.render();
      }
      const day = e.target.closest(".cal__day.is-selectable");
      if (!day) return;
      const iso = day.dataset.date;
      this.error = "";

      if (this.o.mode === "toggle") {
        this.toggled.has(iso) ? this.toggled.delete(iso) : this.toggled.add(iso);
      } else if (!this.start || this.end || iso <= this.start) {
        this.start = iso; this.end = null;
      } else {
        const n = D.diffDays(this.start, iso), p = C.properties[this.o.property];
        if (n < p.minNights) this.error = t("Minimum stay is {n} nights.", { n: p.minNights });
        else this.end = iso;
      }
      this.render(); this.emit();
    }
  }

  window.PJ.RangeCalendar = RangeCalendar;
})();
