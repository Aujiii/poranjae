(function () {
  const { C, D, t, esc, icon, factsHTML, chrome, slideshow, footer, RangeCalendar, Bookings } = window.PJ;
  chrome("index.html");
  footer();

  /* Slideshow + flat-bar dots (bar moves with the photo) */
  const order = (() => {
    const rest = C.photos.filter((p) => p !== C.slideFirst);
    if (C.slideShuffle) for (let k = rest.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [rest[k], rest[j]] = [rest[j], rest[k]]; }
    return C.photos.includes(C.slideFirst) ? [C.slideFirst, ...rest] : rest;
  })();
  const show = slideshow(document.getElementById("bg"), { photos: order });
  const dots = document.getElementById("dots");
  dots.innerHTML = Array.from({ length: show.count }, (_, i) =>
    `<button role="tab" aria-label="${t("Photo {n}", { n: i + 1 })}" class="${i === 0 ? "is-active" : ""}"></button>`).join("");
  const dotEls = [...dots.children];
  show.on((i) => dotEls.forEach((d, j) => { d.classList.toggle("is-active", j === i); d.setAttribute("aria-selected", j === i); }));
  dotEls.forEach((d, i) => d.addEventListener("click", () => show.go(i)));

  /* State */
  const houses = Object.values(C.properties);
  const asked = new URLSearchParams(location.search).get("house");
  let prop = C.properties[asked] ? asked : (houses.find((h) => h.status === "open") || houses[0]).id;
  let stay = { checkIn: null, checkOut: null };

  const lead = document.getElementById("lead");
  const facts = document.getElementById("facts");
  const infoOpen = document.getElementById("info-open");
  const infoSoon = document.getElementById("info-soon");
  const bookCard = document.getElementById("book");
  const cta = document.getElementById("cta");
  const toggle = document.getElementById("toggle");
  // One button per house in config.js; with a single house it's a name tag.
  toggle.insertAdjacentHTML("beforeend", houses.map((h) =>
    `<button type="button" data-prop="${h.id}" aria-pressed="${h.id === prop}"><span>${t(h.name)}</span></button>`).join(""));
  if (houses.length === 1) toggle.remove(); // one stay: no switch needed

  const cal = new RangeCalendar(document.getElementById("cal"), {
    property: "34",
    onChange(s) { stay = s; dockState(); }
  });

  function swap(showEl, hideEl) {
    if (!hideEl.classList.contains("is-hidden")) {
      hideEl.classList.add("is-fading");
      setTimeout(() => {
        hideEl.classList.add("is-hidden"); hideEl.classList.remove("is-fading");
        showEl.classList.remove("is-hidden"); showEl.classList.add("is-fading");
        requestAnimationFrame(() => requestAnimationFrame(() => showEl.classList.remove("is-fading")));
      }, 250);
    }
  }

  function setProp(id, first) {
    prop = id;
    const p = C.properties[id];
    if (toggle.isConnected) {
      toggle.dataset.active = id;
      toggle.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.prop === id));
    }
    const open = p.status === "open";
    if (open) { lead.textContent = t(p.lead); facts.innerHTML = factsHTML(p); }
    if (first) {
      infoOpen.classList.toggle("is-hidden", !open); infoSoon.classList.toggle("is-hidden", open);
    } else open ? swap(infoOpen, infoSoon) : swap(infoSoon, infoOpen);
    bookCard.classList.toggle("is-soon", !open);
    cta.disabled = !open;
    cta.textContent = open ? t("Book Your Stay") : t("Coming Soon...");
    if (open) {
      cal.setProperty(id);
      Bookings.loadAvailability(id).then(() => cal.refresh()).catch(() => {}); // booking page re-checks anyway
    }
    if (typeof dockState === "function") dockState();
  }

  toggle.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-prop]");
    if (b && b.dataset.prop !== prop) setProp(b.dataset.prop);
  });

  /* Booking dock: the panel stays collapsed into a slim bar above the dots.
     Hover (mouse) or click/tap opens it; a click keeps it open until the bar
     is clicked again, Escape is pressed or the visitor clicks elsewhere. */
  const stayEl = document.getElementById("stay"), panel = document.getElementById("stay-panel");
  const dock = document.getElementById("dock");
  const dockHouse = document.getElementById("dock-house"), dockStatus = document.getElementById("dock-status");
  const dockDates = document.getElementById("dock-dates"), dockCta = document.getElementById("dock-cta");
  function dockState() {
    const p = C.properties[prop], open = p.status === "open";
    dockHouse.textContent = t(p.name);
    dockStatus.textContent = open ? t("Booking open") : t("Coming soon");
    stayEl.classList.toggle("is-soon", !open);
    dockDates.textContent = !open ? "" : stay.checkIn && stay.checkOut
      ? `${D.range(stay.checkIn, stay.checkOut)} · ${t("{n} nights", { n: D.diffDays(stay.checkIn, stay.checkOut) })}`
      : stay.checkIn ? `${D.fmtShort(stay.checkIn)} → …` : t("Select dates");
    dockCta.textContent = open ? t("Book Your Stay") : t("Take a look");
  }
  let pinned = false, hoverOff = false, closeT = null;
  function setOpen(open) {
    clearTimeout(closeT); closeT = null;
    stayEl.classList.toggle("is-open", open);
    dock.setAttribute("aria-expanded", open);
    dock.setAttribute("aria-label", t(open ? "Hide booking panel" : "Show booking panel"));
    panel.inert = !open;
    if (!open) { pinned = false; stayEl.classList.remove("is-settled"); }
  }
  panel.addEventListener("transitionend", (e) => { if (e.target === panel && stayEl.classList.contains("is-open")) stayEl.classList.add("is-settled"); });
  const canHover = matchMedia("(hover: hover) and (pointer: fine)");
  const isOpen = () => stayEl.classList.contains("is-open");
  const inside = (el) => !!(el && el.closest && el.closest("#stay-panel, #dock"));
  // Hover opens only from the bar itself, not the space around it.
  dock.addEventListener("pointerenter", (e) => {
    if (e.pointerType === "mouse" && canHover.matches && !hoverOff && !isOpen()) setOpen(true);
  });
  dock.addEventListener("pointerleave", () => { hoverOff = false; });
  // Opened by hover: closes once the cursor is outside the panel and the bar.
  document.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse" || !isOpen() || pinned) return;
    if (inside(e.target)) { clearTimeout(closeT); closeT = null; }
    else if (!closeT) closeT = setTimeout(() => { closeT = null; if (!pinned) setOpen(false); }, 180);
  });
  document.documentElement.addEventListener("mouseleave", () => { if (isOpen() && !pinned) setOpen(false); });
  // Opened by a click or tap: stays open until a click outside.
  dock.addEventListener("click", () => {
    if (isOpen() && pinned) { setOpen(false); hoverOff = true; return; } // the bar's arrow closes it too
    pinned = true; setOpen(true);
  });
  // a click anywhere inside the open panel keeps it open
  panel.addEventListener("pointerdown", () => { pinned = true; });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && stayEl.classList.contains("is-open")) { setOpen(false); dock.focus(); } });
  document.addEventListener("pointerdown", (e) => { if (isOpen() && !inside(e.target)) setOpen(false); });
  dockState(); setOpen(false);

  cta.addEventListener("click", () => {
    const q = new URLSearchParams({ house: prop });
    if (stay.checkIn) q.set("in", stay.checkIn);
    if (stay.checkOut) q.set("out", stay.checkOut);
    // small delay so the grey "pressed" state is visible before navigating
    setTimeout(() => { location.href = "booking.html?" + q.toString(); }, 140);
  });

  /* Photo rail: the photo in focus is large, the rest step down in size.
     Drag or swipe to move; arrows and keyboard focus work too. */
  const rail = document.getElementById("rail");
  if (rail) {
    const stage = document.getElementById("rail-stage");
    const all = window.PJ.galleryPhotos(), feat = all.filter((p) => p.featured);
    const pics = (feat.length ? feat : all).slice(0, 10);
    rail.innerHTML = pics.map((p) => `<li class="rail__card"><a href="gallery.html#photo-${p.n}" draggable="false">
        <img src="${esc(p.src)}" alt="" loading="lazy" decoding="async" draggable="false">
        <span>${esc(t(p.caption))}</span></a></li>`).join("") +
      `<li class="rail__card rail__card--more"><a href="gallery.html" draggable="false"><span>${esc(t("View the gallery"))}</span>${icon.chevR}</a></li>`;
    const cards = [...rail.children];
    const prev = document.getElementById("rail-prev"), next = document.getElementById("rail-next");
    prev.innerHTML = icon.chevL; prev.setAttribute("aria-label", t("Previous photo"));
    next.innerHTML = icon.chevR; next.setAttribute("aria-label", t("Next photo"));
    let cur = 0, x0 = null, dx = 0, dragged = false;
    const go = (i) => {
      cur = Math.max(0, Math.min(cards.length - 1, i));
      rail.style.setProperty("--i", cur);
      cards.forEach((c, n) => c.classList.toggle("is-active", n === cur));
      prev.disabled = cur === 0; next.disabled = cur === cards.length - 1;
    };
    // line the focused card up with the page's text column
    const edge = () => stage.style.setProperty("--edge", Math.round(document.querySelector(".rail__head").getBoundingClientRect().left) + "px");
    addEventListener("resize", edge); edge(); go(0);
    prev.addEventListener("click", () => go(cur - 1));
    next.addEventListener("click", () => go(cur + 1));
    rail.addEventListener("focusin", (e) => { if (x0 != null) return; const c = e.target.closest(".rail__card"); if (c) go(cards.indexOf(c)); });

    stage.addEventListener("pointerdown", (e) => { if (e.button || e.target.closest(".rail__side")) return; x0 = e.clientX; dx = 0; dragged = false; });
    addEventListener("pointermove", (e) => {
      if (x0 == null) return;
      dx = e.clientX - x0;
      if (!dragged && Math.abs(dx) > 6) { dragged = true; rail.classList.add("is-dragging"); }
      if (dragged) rail.style.setProperty("--drag", `${dx * 0.9}px`);
    });
    const end = () => {
      if (x0 == null) return;
      x0 = null; rail.classList.remove("is-dragging"); rail.style.setProperty("--drag", "0px");
      if (dragged && Math.abs(dx) > 50) go(cur + (dx < 0 ? 1 : -1) * Math.max(1, Math.round(Math.abs(dx) / 420)));
    };
    addEventListener("pointerup", end); addEventListener("pointercancel", end);
    rail.addEventListener("click", (e) => {
      const c = e.target.closest(".rail__card"); if (!c) return;
      if (dragged) { e.preventDefault(); dragged = false; return; }
      const n = cards.indexOf(c);
      if (n !== cur) { e.preventDefault(); go(n); } // a side card comes into focus first
    });
  }

  /* Guest reviews from Airbnb, Google and this website. Hidden until there are some. */
  (async () => {
    const list = await Bookings.reviews();
    if (!list.length) return;
    const { reviewSummary } = window.PJ;
    const sum = reviewSummary(list);
    const NAME = { airbnb: "Airbnb", google: "Google", website: t("Our guests") };
    const stars = (r) => `<span class="stars" aria-label="${t("{n} out of 5", { n: r })}">${"★".repeat(Math.round(r))}<i>${"★".repeat(5 - Math.round(r))}</i></span>`;
    const month = (d) => { const x = /^(\d{4})-(\d{2})/.exec(d || ""); return x ? new Date(+x[1], +x[2] - 1, 1).toLocaleDateString(C.locale, { month: "long", year: "numeric" }) : ""; };
    document.getElementById("rv-score").innerHTML = `
      <div class="reviews__avg"><strong>${sum.average.toFixed(1)}</strong>${stars(sum.average)}<span>${t(sum.count === 1 ? "{n} review" : "{n} reviews", { n: sum.count })}</span></div>
      <ul class="reviews__sources">${sum.sources.map((x) => `<li><b>${esc(NAME[x.source] || x.source)}</b> ${x.average.toFixed(1)} ★ <span>(${x.count})</span></li>`).join("")}</ul>`;
    const SHOW = 6;
    document.getElementById("rv-list").innerHTML = list.map((r, i) => `
      <li class="review${i >= SHOW ? " is-more" : ""}"${i >= SHOW ? " hidden" : ""}>
        <div class="review__top">${stars(r.rating)}<span class="review__src review__src--${esc(r.source)}">${esc(NAME[r.source] || r.source)}</span></div>
        <blockquote class="review__text"${r.lang ? ` lang="${esc(r.lang)}"` : ""}>${esc(r.text)}</blockquote>
        <p class="review__by"><b>${esc(r.name)}</b>${r.from ? ` · ${esc(r.from)}` : ""}${r.date ? `<span>${esc(month(r.date))}</span>` : ""}</p>
      </li>`).join("");
    const rc = C.reviews || {};
    document.getElementById("rv-foot").innerHTML = [
      list.length > SHOW ? `<button type="button" class="btn btn--md btn--ghost" id="rv-more">${t("Show all reviews")}</button>` : "",
      rc.airbnbUrl ? `<a class="reviews__link" href="${esc(rc.airbnbUrl)}" target="_blank" rel="noopener">${t("Read our reviews on Airbnb")}</a>` : "",
      rc.googleUrl ? `<a class="reviews__link" href="${esc(rc.googleUrl)}" target="_blank" rel="noopener">${t("Read our reviews on Google")}</a>` : ""
    ].join("");
    document.getElementById("rv-more")?.addEventListener("click", (e) => {
      document.querySelectorAll(".review.is-more").forEach((el) => (el.hidden = false));
      e.target.remove();
    });
    document.getElementById("reviews").hidden = false;
  })().catch(() => {});

  /* Bottom sheet tab */
  const sheet = document.getElementById("sheet");
  sheet.innerHTML = icon.chevD;
  sheet.setAttribute("aria-label", t("Scroll to more"));
  sheet.addEventListener("click", () => document.getElementById("more").scrollIntoView({ behavior: "smooth" }));
  const io = new IntersectionObserver(([e]) => { sheet.style.opacity = e.isIntersecting ? "0" : "1"; sheet.style.pointerEvents = e.isIntersecting ? "none" : ""; });
  io.observe(document.getElementById("more"));
  sheet.style.transition = "opacity .3s";

  setProp(prop, true);
})();
