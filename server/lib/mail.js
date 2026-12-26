// Booking emails: a confirmation, date-change or cancellation notice for the
// guest (in the language they booked in) and a short notice for the host.
// Sending never blocks or undoes a booking; a failure is noted in the
// booking's history so the host can follow up by hand.

const T = {
  en: {
    booked: (b, h) => `Your stay at ${h} is confirmed · ${b.code}`,
    changed: (b, h) => `Your reservation at ${h} has been updated · ${b.code}`,
    cancelled: (b) => `Your reservation ${b.code} has been cancelled`,
    hi: (n) => `Dear ${n},`,
    bookedIntro: (h, date) => `Thank you for choosing ${h}. Your stay is confirmed, and we're truly looking forward to welcoming you on ${date}. We'll have everything ready for you.`,
    bookedMore: "Your details are below. If there's anything we can do to make your stay special, an early arrival, a celebration or a question about Seoul, just send us a message. We'd be glad to help.",
    changedIntro: "Your reservation has been updated. Here are the details of your stay now.",
    message: "Send us a message", shuttle: "Shuttle", arrival: (x) => `Arrival pickup at ${x}`, departure: (x) => `Departure drop-off at ${x}`,
    calendar: "The attached calendar file adds your stay to your calendar.",
    cancelledIntro: "Your reservation has been cancelled.",
    cancelledByHost: "We're sorry, but we had to cancel your reservation. A full refund has been issued.",
    code: "Reservation code", house: "House", checkIn: "Check-in", checkOut: "Check-out", nights: "Nights",
    guests: "Guests", paid: "Total paid", refund: "Refund", from: "from", until: "until",
    refundNote: "Refunds usually reach your card within 3–7 business days, depending on your bank.",
    manage: "View or manage your reservation", manageNote: (code) => `Use your code ${code} and this email address on the Manage Reservation page.`,
    soon: "We'll send check-in details and directions a few days before you arrive.",
    map: "Find us on Google Maps", questions: "Questions? Just reply to this email.", sign: "Warm regards,\nPoranjae",
    adults: (n) => `${n} adult${n === 1 ? "" : "s"}`, children: (n) => `${n} child${n === 1 ? "" : "ren"}`, infants: (n) => `${n} infant${n === 1 ? "" : "s"}`,
    receipt: "Payment receipt", n: (k) => String(k)
  },
  ko: {
    booked: (b, h) => `${h} 예약이 확정되었습니다 · ${b.code}`,
    changed: (b, h) => `${h} 예약이 변경되었습니다 · ${b.code}`,
    cancelled: (b) => `예약(번호 ${b.code})이 취소되었습니다`,
    hi: (n) => `${n}님, 안녕하세요.`,
    bookedIntro: (h, date) => `포란재를 찾아 주셔서 진심으로 감사드립니다. 예약이 확정되었습니다. ${date}, 손님을 맞이할 날을 손꼽아 기다리겠습니다. 편안히 머무실 수 있도록 정성껏 준비해 두겠습니다.`,
    bookedMore: "예약 내용은 아래와 같습니다. 이른 도착, 기념일, 서울 여행에 관한 궁금한 점 등 무엇이든 편하게 메시지를 보내 주세요. 기꺼이 도와드리겠습니다.",
    changedIntro: "예약이 변경되었습니다. 변경된 예약 내용은 아래와 같습니다.",
    message: "메시지 보내기", shuttle: "셔틀", arrival: (x) => `도착 시 픽업 ${x}`, departure: (x) => `출발 시 샌딩 ${x}`,
    calendar: "첨부된 캘린더 파일로 일정을 캘린더에 추가하실 수 있습니다.",
    cancelledIntro: "예약이 취소되었습니다.",
    cancelledByHost: "죄송합니다. 부득이하게 예약을 취소하게 되었습니다. 결제하신 금액은 전액 환불됩니다.",
    code: "예약 번호", house: "숙소", checkIn: "체크인", checkOut: "체크아웃", nights: "숙박",
    guests: "인원", paid: "결제 금액", refund: "환불 금액", from: "", until: "",
    refundNote: "환불 금액은 카드사에 따라 영업일 기준 3~7일 이내에 반영됩니다.",
    manage: "예약 확인 및 변경", manageNote: (code) => `예약 관리 페이지에서 예약 번호(${code})와 이 이메일 주소로 확인하실 수 있습니다.`,
    soon: "체크인 안내와 오시는 길은 도착 며칠 전에 보내드리겠습니다.",
    map: "Google 지도에서 보기", questions: "궁금하신 점은 이 메일에 회신해 주세요.", sign: "감사합니다.\n포란재 드림",
    adults: (n) => `성인 ${n}명`, children: (n) => `어린이 ${n}명`, infants: (n) => `유아 ${n}명`,
    receipt: "결제 영수증", n: (k) => `${k}박`
  }
};

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const krw = (n) => `₩${Math.round(n || 0).toLocaleString("en-US")}`;

/**
 * @param send       async ({ from, to, replyTo, subject, text, html }) => void
 * @param from       sender address, e.g. "Poranjae <poranjae1934@gmail.com>"
 * @param hostEmail  where host notices go
 * @param publicUrl  the live site, for the Manage Reservation link
 */
export function createMailer({ PJ, send, from, hostEmail, publicUrl = "" }) {
  const { C, D } = PJ;
  const KO_NAMES = { "34": "포란재 34" };

  function fmtDate(iso, lang) {
    return D.parse(iso).toLocaleDateString(lang === "ko" ? "ko-KR" : "en-US", { weekday: "short", year: "numeric", month: "short", day: "numeric" });
  }
  function guestsText(g, t) {
    return [t.adults(g.adults), g.children ? t.children(g.children) : "", g.infants ? t.infants(g.infants) : ""].filter(Boolean).join(", ");
  }

  function guestEmail(event, b, extra = {}) {
    const lang = b.lang === "ko" ? "ko" : "en", t = T[lang];
    const house = lang === "ko" ? KO_NAMES[b.property] || C.properties[b.property].name : C.properties[b.property].name;
    const hangul = /[\uac00-\ud7a3]/.test(b.guest.lastName + b.guest.firstName);
    const name = lang !== "ko" ? b.guest.firstName : hangul ? `${b.guest.lastName}${b.guest.firstName}` : `${b.guest.firstName} ${b.guest.lastName}`;
    const manageUrl = publicUrl ? `${publicUrl.replace(/\/$/, "")}/manage.html?code=${encodeURIComponent(b.code)}` : "";
    const receipt = (b.payment.charges || []).map((c) => c.receiptUrl).filter(Boolean).pop();
    const subject = t[event](b, house);
    const longDate = D.parse(b.checkIn).toLocaleDateString(lang === "ko" ? "ko-KR" : "en-US", { weekday: "long", month: "long", day: "numeric" });
    const intro = event === "booked" ? t.bookedIntro(house, longDate) : event === "changed" ? t.changedIntro : extra.by === "host" ? t.cancelledByHost : t.cancelledIntro;
    const more = event === "booked" ? t.bookedMore : "";
    const mailto = `mailto:${C.contact.email}?subject=${encodeURIComponent(`Reservation ${b.code}`)}`;
    const sh = b.extras && b.extras.shuttle;

    const rows = [[t.code, b.code], [t.house, house]];
    if (event !== "cancelled") {
      rows.push([t.checkIn, `${fmtDate(b.checkIn, lang)} · ${t.from} ${C.checkInTime}`.replace(" ·  ", " · ")],
        [t.checkOut, `${fmtDate(b.checkOut, lang)} · ${t.until} ${C.checkOutTime}`.replace(" ·  ", " · ")],
        [t.nights, t.n(b.nights)], [t.guests, guestsText(b.guests, t)]);
      if (sh) rows.push([t.shuttle, [sh.arrival ? t.arrival(sh.arrival) : "", sh.departure ? t.departure(sh.departure) : ""].filter(Boolean).join(" · ") + (sh.note ? ` (${sh.note})` : "")]);
      rows.push([t.paid, krw(b.payment.amount - (b.payment.refunded || 0))]);
    } else rows.push([t.checkIn, fmtDate(b.checkIn, lang)], [t.checkOut, fmtDate(b.checkOut, lang)]);
    if (extra.refundedKrw > 0) rows.push([t.refund, krw(extra.refundedKrw)]);

    const notes = [];
    if (extra.refundedKrw > 0) notes.push(t.refundNote);
    if (event !== "cancelled") notes.push(t.soon, t.calendar);

    const text = [
      t.hi(name), "", intro, "", ...(more ? [more, ""] : []),
      ...rows.map(([k, v]) => `${k}: ${v}`), "",
      ...notes.flatMap((n) => [n, ""]),
      ...(event !== "cancelled" && manageUrl ? [`${t.manage}: ${manageUrl}`, t.manageNote(b.code), ""] : []),
      ...(event !== "cancelled" && receipt ? [`${t.receipt}: ${receipt}`, ""] : []),
      ...(C.contact.mapsUrl && event !== "cancelled" ? [`${t.map}: ${C.contact.mapsUrl}`, ""] : []),
      `${t.message}: ${C.contact.email}`, t.questions, "", t.sign
    ].join("\n");

    const btn = (href, label, ghost) => `<a href="${esc(href)}" style="display:inline-block;margin:0 0 8px;${ghost ? "background:#fff;color:#0b0b0b;border:1px solid #0b0b0b" : "background:#0b0b0b;color:#fff;border:1px solid #0b0b0b"};text-decoration:none;padding:12px 26px;border-radius:999px;font-size:15px">${esc(label)}</a>`;
    const html = `<!doctype html><html lang="${lang}"><body style="margin:0;background:#f1efec;padding:28px 12px;font-family:Georgia,'Noto Serif KR',serif;color:#1b1714">
<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:6px;padding:36px 34px">
  <p style="margin:0 0 26px;font-size:13px;letter-spacing:.2em;text-transform:uppercase;color:#8a5a2b">Poranjae · 抱卵齋</p>
  <h1 style="font-weight:400;font-size:26px;line-height:1.25;margin:0 0 18px">${esc(subject).replace(b.code, `<span style="white-space:nowrap">${b.code}</span>`)}</h1>
  <p style="font-size:16px;line-height:1.6;margin:0 0 6px">${esc(t.hi(name))}</p>
  <p style="font-size:16px;line-height:1.6;margin:0 0 ${more ? 14 : 24}px">${esc(intro)}</p>
  ${more ? `<p style="font-size:16px;line-height:1.6;margin:0 0 24px">${esc(more)}</p>` : ""}
  <table style="width:100%;border-collapse:collapse;font-family:Arial,'Noto Sans KR',sans-serif;font-size:14px">
    ${rows.map(([k, v]) => `<tr><td style="padding:9px 0;border-top:1px solid #e6e2dd;color:#7a736c;width:40%">${esc(k)}</td><td style="padding:9px 0;border-top:1px solid #e6e2dd;font-weight:600">${esc(v)}</td></tr>`).join("")}
  </table>
  ${notes.map((n) => `<p style="font-size:14px;line-height:1.6;color:#4d4741;margin:18px 0 0;font-family:Arial,'Noto Sans KR',sans-serif">${esc(n)}</p>`).join("")}
  <p style="margin:26px 0 6px">${event !== "cancelled" && manageUrl ? btn(manageUrl, t.manage) + " &nbsp;" : ""}${btn(mailto, t.message, true)}</p>
  ${event !== "cancelled" && manageUrl ? `<p style="font-size:12px;color:#7a736c;margin:6px 0 0;font-family:Arial,sans-serif">${esc(t.manageNote(b.code))}</p>` : ""}
  <p style="font-size:14px;line-height:1.7;margin:26px 0 0;font-family:Arial,'Noto Sans KR',sans-serif">
    ${event !== "cancelled" && receipt ? `<a href="${esc(receipt)}" style="color:#8a5a2b">${esc(t.receipt)}</a><br>` : ""}
    ${event !== "cancelled" && C.contact.mapsUrl ? `<a href="${esc(C.contact.mapsUrl)}" style="color:#8a5a2b">${esc(t.map)}</a><br>` : ""}
    ${esc(t.questions)}
  </p>
  <p style="font-size:15px;line-height:1.6;margin:26px 0 0;white-space:pre-line">${esc(t.sign)}</p>
</div>
<p style="text-align:center;font-family:Arial,sans-serif;font-size:12px;color:#8d867f;margin:16px 0 0">${esc(C.contact.address)}${C.contact.instagram ? ` · <a href="${esc(C.contact.instagram.url)}" style="color:#8d867f">${esc(C.contact.instagram.handle)}</a>` : ""}</p>
</body></html>`;
    // A calendar entry with the same UID each time: updates replace it in apps that support it.
    const ics = PJ.stayIcs(b, { manageUrl, sequence: Math.floor(Date.now() / 1000), cancelled: event === "cancelled" });
    const attachments = [{ filename: `poranjae-${b.code}.ics`, content: ics, contentType: `text/calendar; charset=utf-8; method=${event === "cancelled" ? "CANCEL" : "PUBLISH"}` }];
    return { to: b.guest.email, subject, text, html, attachments };
  }

  function hostEmailMsg(event, b, extra = {}) {
    const name = `${b.guest.firstName} ${b.guest.lastName}`;
    const dates = D.range(b.checkIn, b.checkOut);
    const what = event === "booked" ? "New booking" : event === "changed" ? "Reservation changed" : extra.by === "host" ? "Cancelled by you" : "Cancelled by guest";
    const sh = b.extras && b.extras.shuttle;
    const subject = `${what} · ${C.properties[b.property].name} · ${dates} · ${name}`;
    const lines = [
      `${what}: ${b.code}`, "",
      `House: ${C.properties[b.property].name}`,
      `Dates: ${dates} (${b.nights} nights)`,
      `Guests: ${guestsText(b.guests, T.en)}`,
      `Name: ${name}`,
      `Email: ${b.guest.email}`,
      `Phone: ${b.guest.phone}`,
      b.guest.country ? `Country: ${b.guest.country}` : "",
      b.guest.arrival ? `Arrival time: ${b.guest.arrival}` : "",
      sh ? `Shuttle: ${[sh.arrival ? `arrival pickup ${sh.arrival} on ${b.checkIn}` : "", sh.departure ? `departure drop-off ${sh.departure} on ${b.checkOut}` : ""].filter(Boolean).join("; ")}${sh.note ? ` (${sh.note})` : ""}` : "",
      b.guest.requests ? `Requests: ${b.guest.requests}` : "",
      `Language: ${b.lang === "ko" ? "Korean" : "English"}`,
      "",
      `Paid: ${krw(b.payment.amount)}${b.payment.refunded ? ` · refunded ${krw(b.payment.refunded)}` : ""}`,
      extra.paidKrw && event === "changed" ? `This change: paid ${krw(extra.paidKrw)}` : "",
      extra.refundedKrw ? `This ${event === "cancelled" ? "cancellation" : "change"}: refunded ${krw(extra.refundedKrw)}` : "",
      "",
      publicUrl ? `Host dashboard: ${publicUrl.replace(/\/$/, "")}/host.html` : ""
    ].filter((l, i, a) => l !== "" || (a[i - 1] !== "" && i > 0));
    return { to: hostEmail, replyTo: b.guest.email, subject, text: lines.join("\n") };
  }

  /** Returns a short note for the booking's history. */
  async function notify(event, b, extra = {}) {
    const sent = [];
    const g = guestEmail(event, b, extra);
    await send({ from, replyTo: hostEmail, ...g });
    sent.push("guest");
    if (hostEmail) { await send({ from, ...hostEmailMsg(event, b, extra) }); sent.push("host"); }
    return { sent: `Email sent (${sent.join(" and ")})` };
  }
  /** A guest left a review: ask the host to approve it. */
  notify.review = async (b, r) => {
    if (!hostEmail) return;
    await send({ from, to: hostEmail, replyTo: b.guest.email, subject: `New review to approve · ${"★".repeat(r.rating)} · ${r.name}`,
      text: [`${r.name}${r.from ? ` (${r.from})` : ""} stayed ${D.range(b.checkIn, b.checkOut)} (${b.code}) and left a review:`, "", `${"★".repeat(r.rating)}${"☆".repeat(5 - r.rating)}`, r.text, "",
        publicUrl ? `Publish or hide it on the host page: ${publicUrl.replace(/\/$/, "")}/host.html` : "Publish or hide it on the host page."].join("\n") });
  };
  return notify;
}

export const _templates = T; // for tests
