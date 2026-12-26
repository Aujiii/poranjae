/* Gallery: masonry-style grid + full-screen viewer (keys, swipe). */
(function () {
  const PJ = window.PJ;
  const { C, t, icon, chrome, staticBg, footer, esc } = PJ;
  chrome("gallery.html");
  footer();
  const sections = PJ.gallerySections();
  const photos = sections.flatMap((x) => x.photos);
  staticBg(document.getElementById("bg"), C.photos[3]);

  const GROUPS = { spaces: t("Room by room"), details: t("Details & craftsmanship") };
  const grid = document.getElementById("gallery");
  const item = (p) => `
    <li class="gallery__item">
      <button type="button" class="gallery__open" data-i="${p.n - 1}" aria-label="${esc(t("Open photo {n}", { n: p.n }))}">
        <img src="${esc(p.src)}" alt="${esc(t(p.caption || p.section))}" loading="${p.n < 3 ? "eager" : "lazy"}" decoding="async">
      </button>
      ${p.caption ? `<p class="gallery__cap"><span>${esc(t(p.caption))}</span></p>` : ""}
    </li>`;
  let num = 0;
  grid.innerHTML = Object.entries(GROUPS).map(([g, title]) => {
    const list = sections.filter((x) => x.group === g);
    if (!list.length) return "";
    return `<section class="gallery-group" id="${g}">
      <h2 class="gallery-group__title">${esc(title)}</h2>
      ${list.map((x) => `<section class="gallery-sec" id="${esc(x.id)}">
        ${x.title ? `<header class="gallery-sec__head"><span class="gallery-sec__n">${String(++num).padStart(2, "0")}</span><h3>${esc(t(x.title))}</h3></header>` : ""}
        <ul class="gallery">${x.photos.map(item).join("")}</ul>
      </section>`).join("")}
    </section>`;
  }).join("");

  // Jump links to each space
  const nav = document.getElementById("gallery-nav");
  nav.setAttribute("aria-label", t("Spaces"));
  nav.innerHTML = sections.filter((x) => x.title).map((x) => `<a href="#${esc(x.id)}">${esc(t(x.title))}</a>`).join("");
  if (!nav.children.length) nav.remove();

  // Photos ease in as they scroll into view
  const io = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); }
  }), { rootMargin: "0px 0px -8% 0px" });
  const items = [...grid.querySelectorAll(".gallery__item")];
  items.forEach((el) => io.observe(el));

  /* ---- Viewer ---- */
  const lb = document.getElementById("lightbox"), img = document.getElementById("lb-img");
  const cap = document.getElementById("lb-cap"), count = document.getElementById("lb-count");
  const closeBtn = document.getElementById("lb-close"), prev = document.getElementById("lb-prev"), next = document.getElementById("lb-next");
  closeBtn.innerHTML = `<span>${t("Close")}</span>`; closeBtn.setAttribute("aria-label", t("Close"));
  prev.innerHTML = icon.chevL; prev.setAttribute("aria-label", t("Previous photo"));
  next.innerHTML = icon.chevR; next.setAttribute("aria-label", t("Next photo"));
  lb.setAttribute("aria-label", t("Photo viewer"));
  let cur = 0, lastFocus = null;

  function show(i) {
    cur = (i + photos.length) % photos.length;
    const p = photos[cur];
    img.classList.remove("is-loaded");
    img.onload = () => img.classList.add("is-loaded");
    img.src = p.src; img.alt = t(p.caption || p.section);
    cap.textContent = [p.section ? t(p.section) : "", p.caption ? t(p.caption) : ""].filter(Boolean).join(" · ");
    count.textContent = `${cur + 1} / ${photos.length}`;
    new Image().src = photos[(cur + 1) % photos.length].src; // preload the next one
  }
  function open(i) {
    lastFocus = document.activeElement;
    show(i); lb.hidden = false; document.body.style.overflow = "hidden";
    requestAnimationFrame(() => lb.classList.add("is-open"));
    closeBtn.focus();
  }
  function close() {
    lb.classList.remove("is-open"); document.body.style.overflow = "";
    setTimeout(() => { lb.hidden = true; }, 350);
    lastFocus?.focus();
  }

  grid.addEventListener("click", (e) => { const b = e.target.closest("[data-i]"); if (b) open(Number(b.dataset.i)); });
  nav?.addEventListener("click", (e) => {
    const a = e.target.closest("a"); if (!a) return;
    e.preventDefault();
    const sec = document.getElementById(a.getAttribute("href").slice(1));
    sec.querySelectorAll(".gallery__item").forEach((el) => el.classList.add("is-in"));
    sec.scrollIntoView({ behavior: "smooth", block: "start" });
    history.replaceState(null, "", a.getAttribute("href"));
  });
  closeBtn.addEventListener("click", close);
  prev.addEventListener("click", () => show(cur - 1));
  next.addEventListener("click", () => show(cur + 1));
  lb.addEventListener("click", (e) => { if (e.target === lb) close(); });
  const secHash = location.hash && !/^#photo-/.test(location.hash) && document.getElementById(decodeURIComponent(location.hash.slice(1)));
  if (secHash) { secHash.querySelectorAll(".gallery__item").forEach((el) => el.classList.add("is-in")); requestAnimationFrame(() => secHash.scrollIntoView({ block: "start" })); }
  const deep = /^#photo-(\d+)$/.exec(location.hash);
  if (deep && photos[deep[1] - 1]) {
    const el = items[deep[1] - 1];
    el.classList.add("is-in");
    el.scrollIntoView({ block: "center" });
    setTimeout(() => open(deep[1] - 1), 250);
  }
  document.addEventListener("keydown", (e) => {
    if (lb.hidden) return;
    if (e.key === "Escape") close();
    else if (e.key === "ArrowLeft") show(cur - 1);
    else if (e.key === "ArrowRight") show(cur + 1);
  });
  // Swipe on phones
  let x0 = null;
  lb.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  lb.addEventListener("touchend", (e) => {
    if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null;
    if (Math.abs(dx) > 50) show(cur + (dx < 0 ? 1 : -1));
  });
})();
