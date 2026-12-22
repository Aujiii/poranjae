// Minimal iCalendar (.ics) reading and writing: enough for the all-day
// "reserved" events Airbnb, Booking.com and Google Calendar exchange.

/** Reads VEVENTs. Dates come back as YYYY-MM-DD; `end` is exclusive (the checkout day). */
export function parseIcs(text) {
  const lines = String(text).replace(/\r\n?/g, "\n").replace(/\n[ \t]/g, "").split("\n");
  const events = [];
  let ev = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") ev = {};
    else if (line === "END:VEVENT") { if (ev && ev.start) events.push(ev); ev = null; }
    else if (ev) {
      const i = line.indexOf(":");
      if (i < 0) continue;
      const name = line.slice(0, i).split(";")[0].toUpperCase();
      const value = line.slice(i + 1);
      if (name === "DTSTART") ev.start = icsDate(value);
      else if (name === "DTEND") ev.end = icsDate(value);
      else if (name === "SUMMARY") ev.summary = unescapeText(value);
      else if (name === "UID") ev.uid = value;
      else if (name === "STATUS") ev.status = value.toUpperCase();
    }
  }
  return events.filter((e) => e.start && e.status !== "CANCELLED");
}

/** Every night covered by the events (a one-day event with no end blocks that night). */
export function nightsFromEvents(events, D) {
  const set = new Set();
  for (const e of events) {
    const end = e.end && e.end > e.start ? e.end : D.iso(D.addDays(D.parse(e.start), 1));
    D.nights(e.start, end).forEach((n) => set.add(n));
  }
  return [...set].sort();
}

/** Joins single nights into stays: ["2027-01-05","2027-01-06"] → [{ start: "2027-01-05", end: "2027-01-07" }]. */
export function nightsToRanges(nights, D) {
  const out = [];
  for (const n of [...new Set(nights)].sort()) {
    const last = out[out.length - 1];
    if (last && last.end === n) last.end = D.iso(D.addDays(D.parse(n), 1));
    else out.push({ start: n, end: D.iso(D.addDays(D.parse(n), 1)) });
  }
  return out;
}

/** events: [{ uid, start, end, summary }] with YYYY-MM-DD dates. */
export function buildIcs({ name, events, stamp = new Date() }) {
  const dt = stamp.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const d = (iso) => iso.replace(/-/g, "");
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Poranjae//Bookings//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(name)}`
  ];
  for (const e of events) {
    lines.push("BEGIN:VEVENT", `UID:${e.uid}`, `DTSTAMP:${dt}`,
      `DTSTART;VALUE=DATE:${d(e.start)}`, `DTEND;VALUE=DATE:${d(e.end)}`,
      `SUMMARY:${escapeText(e.summary)}`, "TRANSP:OPAQUE", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}

function icsDate(v) {
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(v.trim());
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
const escapeText = (s) => String(s ?? "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const unescapeText = (s) => s.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1");
