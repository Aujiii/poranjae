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
  let prop = new URLSearchParams(location.search).get("house") === "36" ? "36" : "34";
  let stay = { checkIn: null, checkOut: null };

  const lead = document.getElementById("lead");
  const facts = document.getElementById("facts");
  const infoOpen = document.getElementById("info-open");
  const infoSoon = document.getElementById("info-soon");
  const bookCard = document.getElementById("book");
  const cta = document.getElementById("cta");
  const toggle = document.getElementById("toggle");

  const cal = new RangeCalendar(document.getElementById("cal"), {
    property: "34",
    onChange(s) { stay = s; }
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
    toggle.dataset.active = id;
    toggle.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.prop === id));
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
  }

  toggle.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-prop]");
    if (b && b.dataset.prop !== prop) setProp(b.dataset.prop);
  });

  /* Phones: the calendar stays folded away until "Book Your Stay" is tapped. */
  const phone = matchMedia("(max-width: 600px)");
  const fold = () => bookCard.classList.toggle("is-folded", phone.matches && !bookCard.dataset.opened);
  phone.addEventListener("change", fold); fold();

  cta.addEventListener("click", () => {
    if (bookCard.classList.contains("is-folded")) {
      bookCard.dataset.opened = "1"; fold();
      setTimeout(() => bookCard.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
      return;
    }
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
    const pics = C.gallery || [];
    const pad = (n) => String(n).padStart(2, "0");
    rail.innerHTML = pics.map((p, i) => `<li class="rail__card"><a href="gallery.html#photo-${i + 1}" draggable="false">
        <img src="${esc(p.src)}" alt="" loading="lazy" decoding="async" draggable="false">
        <span>${esc(t(p.caption))}</span></a></li>`).join("") +
      `<li class="rail__card rail__card--more"><a href="gallery.html" draggable="false"><span>${esc(t("View the gallery"))}</span>${icon.chevR}</a></li>`;
    const cards = [...rail.children];
    const prev = document.getElementById("rail-prev"), next = document.getElementById("rail-next");
    const num = document.getElementById("rail-n");
    document.getElementById("rail-total").textContent = ` / ${pad(pics.length)}`;
    prev.innerHTML = icon.chevL; prev.setAttribute("aria-label", t("Previous photo"));
    next.innerHTML = icon.chevR; next.setAttribute("aria-label", t("Next photo"));
    let cur = 0, x0 = null, dx = 0, dragged = false;
    const go = (i) => {
      cur = Math.max(0, Math.min(cards.length - 1, i));
      rail.style.setProperty("--i", cur);
      cards.forEach((c, n) => c.classList.toggle("is-active", n === cur));
      num.textContent = pad(Math.min(cur + 1, pics.length));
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
