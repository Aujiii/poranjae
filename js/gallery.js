/* Gallery: masonry-style grid + full-screen viewer (keys, swipe). */
(function () {
  const { C, t, icon, chrome, staticBg, footer, esc } = window.PJ;
  chrome("gallery.html");
  footer();
  const photos = C.gallery || C.photos.map((src) => ({ src, caption: "" }));
  staticBg(document.getElementById("bg"), C.photos[3]);

  const grid = document.getElementById("gallery");
  grid.innerHTML = photos.map((p, i) => `
    <li class="gallery__item">
      <button type="button" class="gallery__open" data-i="${i}" aria-label="${esc(t("Open photo {n}", { n: i + 1 }))}">
        <img src="${esc(p.src)}" alt="${esc(t(p.caption))}" loading="${i < 3 ? "eager" : "lazy"}" decoding="async">
      </button>
      <p class="gallery__cap"><b>${String(i + 1).padStart(2, "0")}</b><span>${esc(t(p.caption))}</span></p>
    </li>`).join("");

  // Photos ease in as they scroll into view
  const io = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); }
  }), { rootMargin: "0px 0px -8% 0px" });
  grid.querySelectorAll(".gallery__item").forEach((el) => io.observe(el));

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
    img.src = p.src; img.alt = t(p.caption);
    cap.textContent = t(p.caption);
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
  closeBtn.addEventListener("click", close);
  prev.addEventListener("click", () => show(cur - 1));
  next.addEventListener("click", () => show(cur + 1));
  lb.addEventListener("click", (e) => { if (e.target === lb) close(); });
  const deep = /^#photo-(\d+)$/.exec(location.hash);
  if (deep && photos[deep[1] - 1]) {
    const item = grid.children[deep[1] - 1];
    item.classList.add("is-in");
    item.scrollIntoView({ block: "center" });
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
