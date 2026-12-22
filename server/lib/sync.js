// Imports other calendars (Airbnb's iCal link) so their reservations close
// the same nights on this site. If a fetch fails, the nights from the last
// good fetch stay closed: a hiccup at Airbnb must never open booked nights.
import { parseIcs, nightsFromEvents } from "./ical.js";

/**
 * @param feeds  { "34": "https://www.airbnb.co.kr/calendar/ical/....ics" }
 * @param db     the bookings store; results are kept in db.data.external
 */
export function createCalendarSync({ feeds, db, D, fetch = globalThis.fetch, intervalMs = 15 * 60000, log = console, now = () => new Date() }) {
  const S = db.data;
  S.external = S.external || {};
  let timer = null, running = null;

  async function syncOne(prop, url) {
    const prev = S.external[prop] || { nights: [] };
    try {
      const res = await fetch(url, { headers: { "User-Agent": "Poranjae calendar sync" }, signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (!text.includes("BEGIN:VCALENDAR")) throw new Error("Not a calendar file");
      const nights = nightsFromEvents(parseIcs(text), D);
      S.external[prop] = { source: "Airbnb", nights, ok: true, error: null, checkedAt: now().toISOString(), lastSuccessAt: now().toISOString() };
    } catch (e) {
      S.external[prop] = { ...prev, source: "Airbnb", ok: false, error: e.message, checkedAt: now().toISOString() };
      log.warn(`Calendar sync for ${prop} failed: ${e.message}`);
    }
  }

  /** Fetch every feed once. Safe to call while a run is already going. */
  function syncOnce() {
    if (!running) {
      running = Promise.all(Object.entries(feeds).map(([p, u]) => syncOne(p, u)))
        .then(() => db.save())
        .finally(() => { running = null; });
    }
    return running;
  }

  return {
    syncOnce,
    start() {
      if (!Object.keys(feeds).length) return;
      syncOnce();
      timer = setInterval(syncOnce, intervalMs);
      timer.unref?.();
    },
    stop() { clearInterval(timer); },
    status() {
      return Object.fromEntries(Object.keys(feeds).map((p) => {
        const s = S.external[p] || {};
        return [p, { source: "Airbnb", ok: !!s.ok, error: s.error || null, checkedAt: s.checkedAt || null, lastSuccessAt: s.lastSuccessAt || null, nights: (s.nights || []).length }];
      }));
    }
  };
}
