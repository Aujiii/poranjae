/* Shuttle service picker, shared by the booking page and Manage Reservation.
   Guests tick arrival, departure or both and choose a time for each. */
(function () {
  const { C, D, t, money, esc } = window.PJ;

  class ShuttleForm {
    /** value: { arrival, departure, note } as saved on a booking (or null) */
    constructor(el, { value, checkIn, checkOut, onChange } = {}) {
      this.el = el; this.onChange = onChange || (() => {});
      const v = value || {};
      this.s = { arrivalOn: !!v.arrival, arrival: v.arrival || "", departureOn: !!v.departure, departure: v.departure || "", note: v.note || "" };
      this.checkIn = checkIn; this.checkOut = checkOut;
      this.render();
      el.addEventListener("change", (e) => this.read(e));
      el.addEventListener("input", (e) => this.read(e));
    }
    setDates(checkIn, checkOut) { this.checkIn = checkIn; this.checkOut = checkOut; this.render(); }
    setState(s) { Object.assign(this.s, s); this.render(); }

    read(e) {
      const x = e.target;
      if (x.dataset.ride) { this.s[x.dataset.ride + "On"] = x.checked; this.render(); if (x.checked) this.el.querySelector(`[data-time="${x.dataset.ride}"]`).focus(); }
      else if (x.dataset.time) this.s[x.dataset.time] = x.value;
      else if ("note" in x.dataset) this.s.note = x.value;
      else return;
      this.el.querySelector(".shuttle__err").textContent = "";
      this.onChange(this.s);
    }

    /** For prices: a ticked ride counts even before its time is filled in. */
    forQuote() { return { arrival: this.s.arrivalOn ? this.s.arrival || "--:--" : null, departure: this.s.departureOn ? this.s.departure || "--:--" : null }; }
    /** What gets saved, or null for no shuttle. */
    value() {
      const out = { arrival: this.s.arrivalOn ? this.s.arrival : null, departure: this.s.departureOn ? this.s.departure : null, note: this.s.note.trim() };
      return out.arrival || out.departure ? out : null;
    }
    /** Error message, or "" when fine. Shows it under the form. */
    validate() {
      const missing = (this.s.arrivalOn && !this.s.arrival) || (this.s.departureOn && !this.s.departure);
      const msg = missing ? t("Choose a time for each shuttle ride.") : "";
      this.el.querySelector(".shuttle__err").textContent = msg;
      if (msg) this.el.querySelector(`[data-time="${this.s.arrivalOn && !this.s.arrival ? "arrival" : "departure"}"]`).focus();
      return msg;
    }

    render() {
      const s = this.s, price = money(C.shuttle.pricePerRide);
      const ride = (k, label, date, hint) => `
        <div class="shuttle__ride${s[k + "On"] ? " is-on" : ""}">
          <label class="shuttle__pick"><input type="checkbox" data-ride="${k}" ${s[k + "On"] ? "checked" : ""}>
            <span>${label}<small>${date ? D.fmt(date) : hint}</small></span></label>
          <label class="shuttle__time"${s[k + "On"] ? "" : " hidden"}><span>${t("Time")}</span><input type="time" step="900" data-time="${k}" value="${esc(s[k])}"></label>
        </div>`;
      this.el.innerHTML = `
        <div class="shuttle__head"><span class="label eyebrow">${t("Shuttle service")}</span><span class="shuttle__price">${t("Optional · {price} per ride", { price })}</span></div>
        <p class="shuttle__sub">${t("A private car for your arrival, your departure, or both.")}</p>
        ${ride("arrival", t("Pickup on arrival"), this.checkIn, t("On your check-in day"))}
        ${ride("departure", t("Drop-off on departure"), this.checkOut, t("On your check-out day"))}
        <div class="field shuttle__note"${s.arrivalOn || s.departureOn ? "" : " hidden"}>
          <label>${t("Pickup or drop-off place, or flight number")} <span style="font-weight:400;color:#888">${t("(optional)")}</span></label>
          <input data-note value="${esc(s.note)}" maxlength="300" placeholder="${esc(t("e.g. Incheon Airport T1, flight KE082"))}">
        </div>
        <p class="shuttle__err" role="alert"></p>`;
    }
  }

  /** "Arrival 14:30 · Departure 10:00", or "" for none. */
  function shuttleText(sh) {
    if (!sh) return "";
    return [sh.arrival ? t("Arrival {time}", { time: sh.arrival }) : "", sh.departure ? t("Departure {time}", { time: sh.departure }) : ""].filter(Boolean).join(" · ");
  }

  window.PJ.ShuttleForm = ShuttleForm;
  window.PJ.shuttleText = shuttleText;
})();
