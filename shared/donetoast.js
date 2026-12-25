// Application Autofill: the "Done" toast. One self-contained function (globalThis.AAF_DONE_TOAST), used
// three ways:
//   - by the content scripts (shared/main.js) on an ordinary page, and as the fallback inside an iframe;
//   - by background.js, which injects exactly this function into the TOP frame of a tab whose form is an
//     embedded iframe (Greenhouse / Lever / Gem / iCIMS on a company site), with chrome.scripting and the
//     activeTab grant from the popup / Alt+Shift+F. Nothing else is ever injected into the top page.
// It must not use anything outside itself (chrome.scripting serializes the function).
//
// data: { filled, kept, needs, blue, drafts, aiError, site, track: { key, status, submittedAt } }   track = this
//       job's entry in the application tracker: a "Mark submitted" button while it is "filled", else its status with an
//       Undo, kept current through chrome.storage.onChanged (background.js TRACK_SUBMIT / TRACK_UNDO / TRACK_STATUS)
// opts: { local }  "need you" scrolls this document to the first yellow field (else it asks the background
//                  to scroll the frame that filled);
//       { frame }  inside an iframe: placed in the part of the iframe that is visible on screen (an embedded
//                  form's iframe is as tall as the form, so a fixed toast would sit far below the fold).
// Stays about 10 s (30 s with a button, a note or a red warning; at least 8 s more after the status changes), or until
// closed.

(() => {
  if (globalThis.AAF_DONE_TOAST) return;
  globalThis.AAF_DONE_TOAST = function showDoneToast(data, opts = {}) {
    const ID = "aaf-done-toast";
    document.getElementById(ID)?.remove();
    document.getElementById("aaf-progress")?.remove(); // the "Autofilling…" panel gives way to this toast
    document.getElementById("aaf-submitted-toast")?.shadowRoot?.querySelector(".x")?.click(); // never both
    const host = document.createElement("div");
    host.id = ID;
    if (data.track && data.track.key) host.dataset.key = data.track.key;
    host.style.cssText = "position:fixed;top:16px;right:16px;z-index:2147483647;";
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>
        .box{font:13px/1.45 system-ui,sans-serif;max-width:300px;background:#fff;color:#111827;border:1px solid #e5e7eb;border-radius:10px;padding:10px 30px 10px 12px;box-shadow:0 6px 18px rgba(0,0,0,.18);position:relative}
        .x{all:unset;position:absolute;top:6px;right:8px;cursor:pointer;color:#6b7280;font-size:15px;line-height:1}
        .dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;vertical-align:middle}
        .needs{cursor:pointer;text-decoration:underline}
        .mut{color:#6b7280}
      </style>
      <div class="box"><button class="x" title="Close">&times;</button></div>`;
    const box = root.querySelector(".box");
    const line = (text, color, cls) => {
      const d = document.createElement("div");
      if (color) {
        const dot = document.createElement("span");
        dot.className = "dot";
        dot.style.background = color;
        d.appendChild(dot);
      }
      const t = document.createElement("span");
      t.textContent = text;
      if (cls) t.className = cls;
      d.appendChild(t);
      box.appendChild(d);
      return t;
    };
    const n = (v) => Number(v) || 0;
    let io = null;
    let marks = null;
    let timer = 0;
    let until = 0;
    // On screen for at least this long from now.
    const stay = (ms) => {
      if (Date.now() + ms < until) return;
      until = Date.now() + ms;
      clearTimeout(timer);
      timer = setTimeout(close, ms);
    };
    const head = document.createElement("div");
    const b = document.createElement("b");
    b.textContent = data.stopped ? "Stopped." : "Done.";
    head.append(b, ` Filled ${n(data.filled)}, kept ${n(data.kept)} (already correct).`);
    box.appendChild(head);
    if (data.aiError) line(`Claude error: ${data.aiError}`);
    if (n(data.honesty)) line(`${n(data.honesty)} question${n(data.honesty) === 1 ? "" : "s"} about using AI / tools on this application (red): answer yourself`, "#dc2626");
    if (n(data.traps)) line(`${n(data.traps)} possible AI-detection trap${n(data.traps) === 1 ? "" : "s"} (red): leave blank`, "#dc2626");
    if (data.note) line(data.note, "#f59e0b");
    const needs = line(`${n(data.needs)} need you (yellow)`, "#f59e0b", n(data.needs) ? "needs" : "");
    if (n(data.blue)) line(`${n(data.blue)} to double-check (blue)`, "#3b82f6");
    line(`${n(data.drafts)} draft${n(data.drafts) === 1 ? "" : "s"} to review`);
    line("Review, then continue / submit yourself.", null, "mut");
    // An adapter's follow-up action (YC: "Redraft note"), only where the content script shows the toast itself.
    if (data.action && typeof opts.onAction === "function") {
      const b2 = document.createElement("button");
      b2.textContent = data.action;
      b2.style.cssText = "all:unset;cursor:pointer;margin-top:6px;background:#111827;color:#fff;padding:4px 10px;border-radius:999px;font-weight:600;display:inline-block";
      b2.addEventListener("click", () => {
        host.remove();
        opts.onAction();
      });
      box.appendChild(b2);
    }
    // The application tracker: this job's status, live. "Mark submitted" while it is "filled" (you submitted it; nothing on
    // the page is clicked); once it is submitted, who set it and an Undo. Any change of the stored list (the button here, a
    // confirmation page, Options) is asked for again, so this never shows an old status.
    let showTrack = null;
    let onStore = null;
    if (data.track && data.track.key) {
      const key = data.track.key;
      const live = document.createElement("div");
      live.className = "tracker";
      live.setAttribute("role", "status");
      live.setAttribute("aria-live", "polite");
      box.appendChild(live);
      const say = (t) => console.log("[autofill]", `tracker: ${t}`);
      const ask = async (msg) => {
        try {
          return (await chrome.runtime.sendMessage({ key, ...msg })) || null;
        } catch {
          return null;
        }
      };
      let shown = null;
      let sentAt = ""; // the date an Undo cleared: pressing Mark submitted again puts it back
      const control = (cls, text, title, css, run) => {
        const c = document.createElement("button");
        c.className = cls;
        c.textContent = text;
        c.title = title;
        c.style.cssText = `all:unset;cursor:pointer;${css}`;
        c.addEventListener("click", async () => {
          if (c.getAttribute("aria-disabled")) return;
          c.setAttribute("aria-disabled", "true");
          const r = await run();
          if (r && r.entry) return;
          c.removeAttribute("aria-disabled");
          c.textContent = "Couldn't save, try again";
          stay(30000);
        });
        return c;
      };
      showTrack = (st, first) => {
        const status = st.status || "";
        if (status === shown) return; // another job changed, or our own press was already shown
        const text =
          status === "submitted" ? (first ? "Already submitted" : st.by === "page" ? "Submitted (the page confirmed it)" : st.by === "button" ? "Marked submitted" : "Submitted (set in Options)")
          : status && status !== "filled" ? `Already in your list as ${status}` : "";
        const had = root.activeElement && live.contains(root.activeElement);
        const was = shown;
        shown = status;
        if (status === "filled") {
          const mark = control("track", "Mark submitted", "Record this application as submitted (Options, Applications)", "margin:6px 6px 0 0;border:1px solid #d1d5db;color:#111827;padding:3px 10px;border-radius:999px;font-weight:600;display:inline-block", async () => {
            const r = await ask({ type: "TRACK_SUBMIT", by: "button", ...(sentAt ? { at: sentAt } : {}) });
            if (r && r.entry) {
              say("marked submitted with the toast's Mark submitted button");
              showTrack({ status: r.entry.status, by: "button", submittedAt: r.entry.submittedAt });
            }
            return r;
          });
          live.replaceChildren(mark);
          if (had) mark.focus();
        } else if (text) {
          const t = document.createElement("span");
          t.className = "state";
          t.textContent = `\u2713 ${text}`;
          t.style.cssText = "color:#047857;font-weight:600";
          const row = document.createElement("div");
          row.style.marginTop = "6px";
          row.append(t);
          if (status === "submitted") {
            const undo = control("undo", "Undo", "Not submitted after all: back to filled", "margin-left:8px;color:#2563eb;text-decoration:underline;font-size:12px", async () => {
              const r = await ask({ type: "TRACK_UNDO" });
              if (r && r.entry) {
                say(`Undo in the toast: back to ${r.entry.status}`);
                sentAt = st.submittedAt || "";
                showTrack({ status: r.entry.status });
              }
              return r;
            });
            row.append(undo);
          }
          live.replaceChildren(row);
          if (had) row.querySelector(".undo")?.focus();
        } else live.replaceChildren(); // deleted from the list
        if (was !== null) stay(status === "filled" ? 30000 : 8000);
      };
      let asked = 0;
      onStore = async (c, area) => {
        if (area !== "local" || !c.applications) return;
        const n1 = ++asked;
        const r = await ask({ type: "TRACK_STATUS" });
        if (r && !r.error && n1 === asked && host.isConnected) showTrack(r);
      };
    }
    if (n(data.needs)) {
      needs.title = "Scroll to the first field that needs you";
      needs.addEventListener("click", () => {
        if (opts.local) document.querySelector('[data-wdaf="needs"]')?.scrollIntoView({ block: "center" });
        else
          try {
            chrome.runtime.sendMessage({ type: "SCROLL_NEEDS" });
          } catch {}
      });
    }
    const close = () => {
      clearTimeout(timer);
      try {
        if (onStore) chrome.storage.onChanged.removeListener(onStore);
      } catch {}
      io?.disconnect();
      marks?.remove();
      host.remove();
    };
    root.querySelector(".x").addEventListener("click", close);
    stay((data.track && data.track.status === "filled") || data.action || data.note || n(data.traps) || n(data.honesty) ? 30000 : 10000);
    (document.body || document.documentElement).appendChild(host);
    if (showTrack) {
      // After the toast is on the page, so a screen reader hears it as a change of the live region.
      showTrack(data.track, true);
      try {
        chrome.storage.onChanged.addListener(onStore);
      } catch {}
    }
    // Inside an iframe: the part of the frame that is on screen. An iframe can't read the page's scroll
    // position, but IntersectionObserver reports its elements against the top-level viewport, so a column
    // of invisible 1px markers (one every 100 px) tells which band of this document is visible; the toast
    // sits near the top of that band and follows it as the page scrolls.
    if (opts.frame && typeof IntersectionObserver === "function") {
      host.style.position = "absolute";
      host.style.top = `${Math.round((document.scrollingElement || document.documentElement).scrollTop + 16)}px`;
      const docH = Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0);
      marks = document.createElement("div");
      marks.setAttribute("aria-hidden", "true");
      marks.style.cssText = "position:absolute;left:0;top:0;width:1px;height:0;pointer-events:none;visibility:hidden;";
      const seen = new Set();
      for (let y = 0; y < docH; y += 100) {
        const m = document.createElement("div");
        m.style.cssText = `position:absolute;left:0;top:${y}px;width:1px;height:1px;`;
        m.dataset.y = String(y);
        marks.appendChild(m);
      }
      (document.body || document.documentElement).appendChild(marks);
      io = new IntersectionObserver((entries) => {
        for (const e of entries) (e.isIntersecting ? seen.add : seen.delete).call(seen, Number(e.target.dataset.y));
        if (!seen.size) return;
        const top = Math.min(...seen);
        host.style.top = `${top + 16}px`;
      });
      for (const m of marks.children) io.observe(m);
    }
    return true;
  };

  // The submitted toast: a job the page confirmed was marked submitted and the Done toast is gone (tracker.js
  // showSubmitted). "Marked submitted: <company> / <role>", Undo, close. Self-contained like the others: background.js
  // injects exactly this function into the top frame of an embedded form's tab.
  // data: { key, name, was: { status, submittedAt }, submittedAt }; opts: { frame } (inside an iframe: in its visible part).
  // Bottom right, never over the page's own buttons and links (or the Autofill button): raised above what it would cover,
  // else further left. 8 s on screen, not counted while hovered, focused by keyboard or in a hidden tab. Returns "shown", or
  // why it wasn't.
  globalThis.AAF_SUBMITTED_TOAST = function showSubmittedToast(data, opts = {}) {
    const ID = "aaf-submitted-toast";
    const tell = async (msg) => {
      try {
        return (await chrome.runtime.sendMessage({ key: data.key, ...msg })) || null;
      } catch {
        return null;
      }
    };
    // Seen = 2 s in a visible tab; until then the tab's next page would still show it (background.js).
    let told = false;
    const seen = () => {
      if (!told) tell({ type: "TRACK_SEEN" });
      told = true;
    };
    const old = document.getElementById(ID);
    if (old && old.dataset.key === data.key && old.dataset.at === data.submittedAt) return "it is already on screen";
    const done = document.getElementById("aaf-done-toast");
    if (done && done.dataset.key === data.key) {
      let ms = 0;
      const t = setInterval(() => {
        if (document.visibilityState === "visible" && (ms += 250) >= 2000) clearInterval(t), seen();
      }, 250);
      return "the Done toast is still open and shows it";
    }
    for (const h of [old, done]) h?.shadowRoot?.querySelector(".x")?.click(); // about another job
    const host = document.createElement("div");
    host.id = ID;
    host.dataset.key = data.key;
    host.dataset.at = data.submittedAt || "";
    host.style.cssText = "position:fixed;left:0;top:0;width:max-content;z-index:2147483647;visibility:hidden;";
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>
        .box{font:13px/1.45 system-ui,sans-serif;max-width:min(300px,calc(100vw - 74px));overflow-wrap:anywhere;background:#fff;color:#111827;border:1px solid #e5e7eb;border-radius:10px;padding:10px 30px 10px 12px;box-shadow:0 6px 18px rgba(0,0,0,.18);position:relative}
        button{all:unset;cursor:pointer}
        button:focus-visible{outline:2px solid #2563eb;outline-offset:2px;border-radius:3px}
        .x{position:absolute;top:6px;right:8px;color:#6b7280;font-size:15px;line-height:1}
        .undo{color:#2563eb;text-decoration:underline;font-size:12px}
        .msg{display:inline;margin-right:8px;color:#047857;font-weight:600}
      </style>
      <div class="box"><div class="msg" role="status" aria-live="polite"></div><button class="undo" title="Not submitted after all: back to what it was">Undo</button><button class="x" title="Close" aria-label="Close">&times;</button></div>`;
    const msg = root.querySelector(".msg");
    const undo = root.querySelector(".undo");
    const x = root.querySelector(".x");
    const text = `\u2713 Marked submitted: ${data.name || "this application"}`;
    msg.textContent = text;
    (document.documentElement || document.body).appendChild(host);
    // A press here never reaches the page (a dialog that closes on any press outside it).
    for (const type of ["pointerdown", "mousedown", "touchstart"]) host.addEventListener(type, (e) => e.stopPropagation());

    // The part of this document on screen, in its own coordinates. An embedded frame is as tall as its form: only an
    // IntersectionObserver knows which part shows, so it is asked again every second. No answer: near the frame's top.
    let band = null;
    let io = null;
    const probe = document.createElement("div");
    if (opts.frame && typeof IntersectionObserver === "function") {
      probe.style.cssText = "position:fixed;inset:0;pointer-events:none;visibility:hidden;";
      probe.setAttribute("aria-hidden", "true");
      document.documentElement.appendChild(probe);
      io = new IntersectionObserver((es) => {
        band = es[es.length - 1].intersectionRect;
        place();
      });
      io.observe(probe);
    }
    const GAP = 12, EDGE = 16, MIN = 8;
    function place() {
      const view = io ? band : { left: 0, top: 0, right: Math.min(innerWidth, document.documentElement.clientWidth || innerWidth), bottom: innerHeight };
      const b = host.getBoundingClientRect();
      let spot = null;
      if (view && view.right - view.left > 0 && view.bottom - view.top > 0) {
        const area = (view.right - view.left) * (view.bottom - view.top);
        const els = [];
        for (const el of document.querySelectorAll('button, a[href], [role="button"], input[type="submit"], input[type="button"], input[type="reset"], [data-aaf-ui]')) {
          const r = el.getBoundingClientRect();
          if (r.width < 1 || r.height < 1 || r.bottom <= view.top || r.top >= view.bottom || r.right <= view.left || r.left >= view.right || r.width * r.height > area / 2) continue;
          const cs = getComputedStyle(el);
          if (cs.visibility === "hidden" || Number(cs.opacity) === 0) continue;
          els.push(r);
          if (els.length >= 200) break;
        }
        const up = (list) => [...new Set(list)].sort((m, n) => m - n);
        const rights = up([EDGE, ...els.map((r) => view.right - r.left + GAP)]).filter((v) => v >= EDGE && view.right - v - b.width >= view.left + MIN);
        const bottoms = up([EDGE, ...els.map((r) => view.bottom - r.top + GAP)]).filter((v) => v >= EDGE && view.bottom - v - b.height >= view.top + MIN);
        search: for (const rt of rights)
          for (const bt of bottoms) {
            const at = { left: view.right - rt - b.width, top: view.bottom - bt - b.height, right: view.right - rt, bottom: view.bottom - bt };
            if (els.some((r) => at.left < r.right && r.left < at.right && at.top < r.bottom && r.top < at.bottom)) continue;
            spot = at;
            break search;
          }
      }
      host.style.visibility = spot ? "visible" : "hidden";
      if (spot) {
        host.style.left = `${Math.round(spot.left)}px`;
        host.style.top = `${Math.round(spot.top)}px`;
      }
      return !!spot;
    }
    let left = 8000;
    let shownFor = 0;
    let hover = false;
    let last = Date.now();
    let n = 0;
    const onMove = () => place();
    const close = () => {
      clearInterval(timer);
      removeEventListener("scroll", onMove, true);
      removeEventListener("resize", onMove);
      io?.disconnect();
      probe.remove();
      host.remove();
      seen();
    };
    const timer = setInterval(() => {
      const dt = Date.now() - last;
      last = Date.now();
      if (io && !band && n === 1) {
        band = { left: 0, top: 0, right: innerWidth, bottom: Math.min(innerHeight, 400) };
        place();
      }
      if (++n % 4 === 0) {
        if (io) io.unobserve(probe), io.observe(probe);
        else place();
      }
      if (document.visibilityState !== "visible" || host.style.visibility === "hidden") return;
      if ((shownFor += dt) >= 2000) seen();
      if (hover || root.activeElement?.matches(":focus-visible")) return;
      if ((left -= dt) <= 0) close();
    }, 250);
    if (!io && !place()) {
      told = true; // not seen: the tab's next page may still show it
      close();
      return "no spot free of the page's buttons";
    }
    // Filled in once it is on the page, so a screen reader hears a change of the live region.
    msg.textContent = "";
    setTimeout(() => {
      if (!msg.textContent) msg.textContent = text;
      place();
    }, 50);
    addEventListener("scroll", onMove, { capture: true, passive: true });
    addEventListener("resize", onMove, { passive: true });
    host.addEventListener("mouseenter", () => (hover = true));
    host.addEventListener("mouseleave", () => (hover = false));
    x.addEventListener("click", close);
    undo.addEventListener("click", async () => {
      if (undo.getAttribute("aria-disabled")) return;
      undo.setAttribute("aria-disabled", "true");
      const r = await tell({ type: "TRACK_UNDO", was: data.was });
      if (!r || r.error) {
        undo.removeAttribute("aria-disabled");
        undo.textContent = "Couldn't save, try again";
        left = 8000;
        return void place();
      }
      const says = !r.entry ? "No longer in your list" : r.changed ? `Undone: back to ${r.entry.status}` : `Not changed: it is ${r.entry.status} now`;
      console.log("[autofill]", `submitted toast: Undo: ${says}`);
      const had = root.activeElement === undo;
      undo.remove();
      if (had) x.focus();
      msg.textContent = says;
      left = 4000;
      place();
    });
    return "shown";
  };

  // The "Autofilling… <step>" panel with a Stop button, shown while a fill runs, in the toast's spot (top
  // right). Self-contained like the toast: background.js injects exactly this function into the TOP frame of
  // an embedded form's tab. data: { step } (update) | { done: true } (remove). opts: { onStop } (the content
  // script's own stop; without it, Stop asks the background, which stops the fill in every frame of the
  // tab); { frame } (inside an iframe: in the part of the frame that's on screen, like the toast).
  globalThis.AAF_PROGRESS_PANEL = function progressPanel(data, opts = {}) {
    const ID = "aaf-progress";
    let host = document.getElementById(ID);
    if (data && data.done) {
      if (host) {
        host.__aafIO?.disconnect();
        host.__aafMarks?.remove();
        host.remove();
      }
      return true;
    }
    if (!host) {
      host = document.createElement("div");
      host.id = ID;
      host.style.cssText = "position:fixed;top:16px;right:16px;z-index:2147483647;";
      const root = host.attachShadow({ mode: "open" });
      root.innerHTML = `
        <style>
          .box{font:13px/1.45 system-ui,sans-serif;display:flex;align-items:center;gap:10px;max-width:320px;background:#fff;color:#111827;border:1px solid #e5e7eb;border-radius:10px;padding:8px 10px 8px 12px;box-shadow:0 6px 18px rgba(0,0,0,.18)}
          .spin{width:10px;height:10px;border-radius:50%;border:2px solid #93c5fd;border-top-color:#2563eb;animation:r .9s linear infinite;flex:none}
          @keyframes r{to{transform:rotate(360deg)}}
          .t{flex:1;min-width:0}
          .step{color:#6b7280;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
          .note{color:#c2410c;font-size:12px}
          button{all:unset;cursor:pointer;background:#111827;color:#fff;padding:5px 10px;border-radius:999px;font-weight:600;flex:none}
          button[disabled]{opacity:.6;cursor:default}
        </style>
        <div class="box"><span class="spin"></span><div class="t"><b>Autofilling…</b> <span class="step"></span><div class="note"></div></div><button class="stop" title="Stop the autofill (fields already filled stay as they are)">Stop</button></div>`;
      const stop = root.querySelector(".stop");
      stop.addEventListener("click", () => {
        stop.disabled = true;
        stop.textContent = "Stopping…";
        if (typeof host.__aafStop === "function") host.__aafStop();
        else
          try {
            chrome.runtime.sendMessage({ type: "STOP_FILL" });
          } catch {}
      });
      (document.body || document.documentElement).appendChild(host);
      if (opts.frame && typeof IntersectionObserver === "function") {
        host.style.position = "absolute";
        host.style.top = `${Math.round((document.scrollingElement || document.documentElement).scrollTop + 16)}px`;
        const docH = Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0);
        const marks = document.createElement("div");
        marks.setAttribute("aria-hidden", "true");
        marks.style.cssText = "position:absolute;left:0;top:0;width:1px;height:0;pointer-events:none;visibility:hidden;";
        const seen = new Set();
        for (let y = 0; y < docH; y += 100) {
          const m = document.createElement("div");
          m.style.cssText = `position:absolute;left:0;top:${y}px;width:1px;height:1px;`;
          m.dataset.y = String(y);
          marks.appendChild(m);
        }
        (document.body || document.documentElement).appendChild(marks);
        const io = new IntersectionObserver((entries) => {
          for (const e of entries) (e.isIntersecting ? seen.add : seen.delete).call(seen, Number(e.target.dataset.y));
          if (seen.size) host.style.top = `${Math.min(...seen) + 16}px`;
        });
        for (const m of marks.children) io.observe(m);
        host.__aafIO = io;
        host.__aafMarks = marks;
      }
    }
    if (opts.onStop) host.__aafStop = opts.onStop;
    host.shadowRoot.querySelector(".step").textContent = (data && data.step) || "";
    host.shadowRoot.querySelector(".note").textContent = (data && data.note) || "";
    return true;
  };
})();
