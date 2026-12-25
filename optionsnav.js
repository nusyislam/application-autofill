// Options page navigation (`globalThis.AAF_NAV`; loaded last). Built from the page at load: one entry per top-level
// section (main > section, its first h2, text as is), and nested entries for the other h2s inside it (Learned answers:
// Pending review, Approved, Recently deleted), so a section added later shows up without editing anything here.
// - Wide windows: a sticky sidebar (#sideNav's list) left of the page; it never reaches the bottom Save bar
//   (max-height from the bar's height, --bar-h).
// - Under 900 px: the list is hidden and a "Jump to section" <select> sits at the top of the page (sticky).
// - A click (or a pick in the select) smooth-scrolls to the heading (instantly with prefers-reduced-motion), CSS
//   scroll-margin-top keeps it clear of the sticky select, sets the URL hash (history.pushState: a refresh or a shared
//   link lands there; Back goes to the previous section) and moves focus to the heading.
// - The entry on screen is aria-current="location" and highlighted: an IntersectionObserver on the sections and
//   headings, plus once per frame while scrolling (the observer alone fires when a section
//   enters the line, a moment before its heading reaches it, and could stay one section behind). The section whose
//   heading is nearest the top of the window (where a click puts it), a heading below it counting only in the top 20%.
// - Pending review mirrors the count shown in its heading (#pendingCount, set by options.js renderPending).
// - Hidden during the setup guide (body.onboarding), which shows one section at a time.
(() => {
  const nav = document.getElementById("sideNav");
  if (!nav) return;
  const list = nav.querySelector("ul");
  const jump = document.getElementById("navJump");
  const used = new Set([...document.querySelectorAll("[id]")].map((e) => e.id));
  const slug = (t) => {
    const base = String(t).toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "section";
    let id = base, n = 2;
    while (used.has(id)) id = `${base}-${n++}`;
    used.add(id);
    return id;
  };
  // A heading's own text, without a count tag inside it.
  const headText = (h) => [...h.childNodes].filter((n) => !(n.nodeType === 1 && n.classList.contains("tag"))).map((n) => n.textContent).join("").trim();

  // ---- build: entries = [{ id, text, sub, target (the element scrolled to), observed (what the observer watches) }]
  const entries = [];
  for (const sec of document.querySelectorAll("main > section")) {
    const hs = [...sec.querySelectorAll(":scope > h2")];
    if (!hs.length) continue;
    hs.forEach((h, i) => {
      const id = i === 0 ? sec.id || (h.id ||= slug(headText(h))) : (h.id ||= slug(headText(h)));
      entries.push({ id, text: headText(h), sub: i > 0, heading: h, target: i === 0 ? sec : h, section: sec });
    });
  }
  for (const e of entries) {
    const li = document.createElement("li");
    if (e.sub) li.className = "sub";
    const a = document.createElement("a");
    a.href = `#${e.id}`;
    a.textContent = e.text;
    a.dataset.target = e.id;
    li.appendChild(a);
    list.appendChild(li);
    e.link = a;
    const o = document.createElement("option");
    o.value = e.id;
    o.textContent = (e.sub ? "\u2003" : "") + e.text;
    jump.appendChild(o);
    e.option = o;
  }

  // ---- go to an entry
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  function go(id, { push = true, smooth = true } = {}) {
    const e = entries.find((x) => x.id === id);
    if (!e) return false;
    e.target.scrollIntoView({ behavior: smooth && !reduced() ? "smooth" : "auto", block: "start" });
    if (push && location.hash !== `#${id}`) history.pushState(null, "", `#${id}`);
    if (!e.heading.hasAttribute("tabindex")) e.heading.setAttribute("tabindex", "-1");
    e.heading.focus({ preventScroll: true });
    // The chosen entry stays highlighted: while the smooth scroll passes other sections, and after it when the
    // section sits too low to reach the line (a short one near the bottom), until it leaves the screen or you scroll.
    pinned = e;
    moving = true;
    clearTimeout(movingTimer);
    movingTimer = setTimeout(() => { moving = false; recompute(); }, 1500);
    setActive(e);
    return true;
  }
  let pinned = null, moving = false, movingTimer = 0;
  addEventListener("scrollend", () => { if (moving) { moving = false; clearTimeout(movingTimer); recompute(); } });
  const unpin = () => { pinned = null; moving = false; };
  for (const t of ["wheel", "touchstart"]) addEventListener(t, unpin, { passive: true });
  addEventListener("keydown", (ev) => { if (/^(Page(Up|Down)|Home|End|Arrow(Up|Down)| )$/.test(ev.key) && !ev.target.closest?.("input, textarea, select, [contenteditable]")) unpin(); });
  list.addEventListener("click", (ev) => {
    const a = ev.target.closest("a[data-target]");
    if (!a) return;
    ev.preventDefault();
    go(a.dataset.target);
  });
  jump.addEventListener("change", () => jump.value && go(jump.value));
  addEventListener("popstate", () => go(location.hash.slice(1), { push: false, smooth: false }));

  // ---- the entry on screen
  let active = null;
  function setActive(e) {
    if (!e || e === active) return;
    if (active) active.link.removeAttribute("aria-current");
    active = e;
    e.link.setAttribute("aria-current", "location");
    jump.value = e.id;
    // Keep the active entry visible in a sidebar that scrolls itself.
    const r = e.link.getBoundingClientRect(), nr = list.getBoundingClientRect();
    if (r.top < nr.top || r.bottom > nr.bottom) e.link.scrollIntoView({ block: "nearest" });
  }
  function recompute() {
    if (pinned) {
      if (moving) return setActive(pinned);
      const r = pinned.target.getBoundingClientRect();
      if (r.top > -2 && r.top < innerHeight) return setActive(pinned);
      pinned = null;
    }
    const line = innerHeight * 0.2;
    const shown = entries.filter((e) => e.target.getClientRects().length);
    let pick = null, best = Infinity;
    for (const e of shown) {
      const top = e.target.getBoundingClientRect().top;
      if (top > line + 1) continue;
      const d = Math.abs(top - (parseFloat(getComputedStyle(e.target).scrollMarginTop) || 0));
      if (d <= best) { best = d; pick = e; }
    }
    const atEnd = scrollY > 0 && scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
    // At the very bottom a short last section never reaches the line: the last one whose top is on screen.
    if (atEnd) for (const e of shown) if (e.target.getBoundingClientRect().top < innerHeight) pick = e;
    setActive(pick || shown[0]);
  }
  // The browser sends these at most once per frame.
  addEventListener("scroll", recompute, { passive: true });
  addEventListener("resize", recompute);
  const io = new IntersectionObserver(recompute, { rootMargin: "-20% 0px -79% 0px", threshold: [0, 1] });
  for (const e of entries) io.observe(e.target);

  // ---- Pending review count: the number its heading shows.
  const count = document.getElementById("pendingCount");
  const pendingEntry = count && entries.find((e) => e.heading.contains(count));
  if (pendingEntry) {
    const badge = document.createElement("span");
    badge.className = "tag nav-count";
    pendingEntry.link.appendChild(badge);
    const sync = () => {
      const n = count.hidden ? "" : count.textContent.trim();
      badge.textContent = n;
      badge.hidden = !n;
      badge.setAttribute("aria-label", n ? `${n} pending` : "");
      pendingEntry.option.textContent = "\u2003" + pendingEntry.text + (n ? ` (${n})` : "");
    };
    new MutationObserver(sync).observe(count, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
    sync();
  }

  // ---- the bottom bar's height bounds the sidebar (it never runs under the Save / Clear fields bar)
  const bar = document.querySelector(".bar");
  const barH = () => document.documentElement.style.setProperty("--bar-h", `${bar ? bar.offsetHeight : 0}px`);
  barH();
  addEventListener("resize", barH);

  // ---- a hash in the URL at load: once the page has its content (load() fills the cards, which moves sections).
  // Chrome's own scroll restoration after a reload can come later than this and undo it, so it is off when there is a hash.
  if (location.hash.length > 1) history.scrollRestoration = "manual";
  const landing = () => location.hash.length > 1 && go(decodeURIComponent(location.hash.slice(1)), { push: false, smooth: false });
  Promise.resolve(typeof optionsReady !== "undefined" ? optionsReady : null).catch(() => {}).then(() => requestAnimationFrame(() => (landing() || recompute())));

  globalThis.AAF_NAV = { entries: () => entries.map(({ id, text, sub }) => ({ id, text, sub })), go, recompute };
})();
