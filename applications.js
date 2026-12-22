// The Applications section of the Options page (loaded after options.js, whose $ and showUndo it uses, and before
// optionsnav.js). `globalThis.AAF_APPS`. The table of applications the tracker keeps (shared/trackrules.js: storage,
// "the same job", the CSV file). Everything here is saved at once, on its own: it isn't part of the page's Save button,
// and every write goes through AAF_TRACK.change, so a fill in another tab is never overwritten.
(() => {
  const T = globalThis.AAF_TRACK;
  const sec = $("#secApps");
  if (!T || !sec) return;
  const COLS = [["company", "Company"], ["role", "Role"], ["portal", "Portal"], ["filledAt", "Filled"], ["submittedAt", "Submitted"], ["status", "Status"], ["url", "Link"]];
  let list = [];
  let deleted = [];
  let sort = { by: "filledAt", dir: -1 };
  let openNote = ""; // the key of the row whose notes box is open
  const plural = (n) => `${n} application${n === 1 ? "" : "s"}`;
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const el = (tag, props = {}, ...kids) => {
    const { data, ...rest } = props;
    const e = Object.assign(document.createElement(tag), rest);
    for (const [k, v] of Object.entries(data || {})) e.dataset[k] = v;
    e.append(...kids);
    return e;
  };
  const say = (t, err = false) => {
    $("#appStatus").textContent = t;
    $("#appStatus").classList.toggle("err", err);
  };

  // ---- the table
  // Blank cells sort last in either direction; the same value keeps the newest fill first.
  function sorted(rows) {
    const val = (e) => (sort.by === "status" ? T.STATUSES.indexOf(e.status) : /At$/.test(sort.by) ? e[sort.by] || "" : String(e[sort.by] || "").toLowerCase());
    return [...rows].sort((a, b) => {
      const [x, y] = [val(a), val(b)];
      if (x === y) return (b.filledAt || "").localeCompare(a.filledAt || "");
      if (x === "" || y === "") return x === "" ? 1 : -1;
      return (typeof x === "number" ? x - y : x.localeCompare(y, undefined, { numeric: true })) * sort.dir;
    });
  }
  function shown() {
    const words = T.norm($("#appSearch").value).split(" ").filter(Boolean);
    const st = $("#appFilter").value;
    return sorted(list.filter((e) => (!st || e.status === st) && words.every((w) => T.norm(`${e.company} ${e.role} ${e.portal} ${e.notes}`).includes(w) || String(e.url).toLowerCase().includes(w))));
  }
  // A note on one line, for the row's preview.
  const PREVIEW = 60;
  const short = (s) => {
    const t = [...s.replace(/\s+/g, " ").trim()];
    return t.length > PREVIEW ? `${t.slice(0, PREVIEW - 1).join("").trimEnd()}\u2026` : t.join("");
  };
  // Opens a row's notes box (closing any other), or closes it. What was typed is saved either way.
  function toggleNote(key) {
    for (const e of list) if (typing.has(T.keyOf(e))) e.notes = typing.get(T.keyOf(e));
    openNote = openNote === key ? "" : key;
    render();
    const box = control(openNote ? "notes" : "note", key);
    box?.focus({ preventScroll: !openNote });
    if (openNote) box?.setSelectionRange(box.value.length, box.value.length);
    saveNotes();
  }
  const control = (act, key) => [...document.querySelectorAll(`#appTable [data-act="${act}"]`)].find((x) => x.dataset.key === key);
  // A redraw waits while you type in a notes box (it would lose the cursor) or hold a button down (it would lose the click).
  let held = false;
  let waiting = false;
  const redraw = () => ((waiting = held || document.activeElement?.dataset?.act === "notes") ? undefined : render());
  const flush = () => setTimeout(() => waiting && redraw());
  $("#appTable").addEventListener("pointerdown", (e) => (held = !!e.target.closest("button, a")));
  for (const t of ["pointerup", "pointercancel"]) document.addEventListener(t, () => ((held = false), flush()), true);
  $("#appTable").addEventListener("focusout", flush);

  function render() {
    waiting = false;
    // Keep the keyboard focus on the same control of the same row (a status change redraws the table).
    const at = document.activeElement?.closest?.("#appTable") ? { ...document.activeElement.dataset } : null;
    const rows = shown();
    const head = el("tr");
    for (const [k, text] of COLS) {
      const on = sort.by === k;
      const th = el("th", { scope: "col", className: /^(company|role)$/.test(k) ? "" : "fit" }, el("button", { type: "button", data: { act: "sort", key: k } }, text, el("span", { textContent: on ? (sort.dir > 0 ? " \u25B2" : " \u25BC") : "", ariaHidden: "true" })));
      if (on) th.setAttribute("aria-sort", sort.dir > 0 ? "ascending" : "descending");
      th.firstChild.addEventListener("click", () => {
        sort = on ? { by: k, dir: -sort.dir } : { by: k, dir: /At$/.test(k) ? -1 : 1 };
        render();
      });
      head.append(th);
    }
    head.append(el("th", { scope: "col", className: "fit" }, el("span", { className: "sr", textContent: "Actions" })));
    const body = el("tbody");
    for (const [i, e] of rows.entries()) {
      const key = T.keyOf(e);
      const name = T.label(e);
      const status = el("select", { ariaLabel: `Status of ${name}`, data: { act: "status", key } }, ...T.STATUSES.map((s) => new Option(cap(s), s, false, s === e.status)));
      status.addEventListener("change", () => edit(key, (x) => T.setStatus(x, status.value)));
      const del = el("button", { type: "button", className: "app-del", textContent: "Delete", ariaLabel: `Delete ${name}`, data: { act: "del", key } });
      del.addEventListener("click", () => remove([key]));
      const open = openNote === key;
      const has = !!e.notes.trim();
      const note = el("button", { type: "button", className: "app-note", data: { act: "note", key } });
      const nameNote = (on) => note.replaceChildren(on ? "Note" : "+ Note", on ? el("span", { className: "dot", ariaHidden: "true" }) : "", el("span", { className: "sr", textContent: ` on ${name}` }));
      nameNote(has);
      note.setAttribute("aria-expanded", String(open));
      note.setAttribute("aria-controls", `appNote${i}`);
      note.addEventListener("click", () => toggleNote(key));
      const link = e.url && T.jobUrl(e.url) ? el("a", { href: e.url, target: "_blank", rel: "noopener noreferrer", ariaLabel: `Open the job page of ${name}` }, el("span", { textContent: "\u2197 ", ariaHidden: "true" }), "Open") : "";
      const day = (v) => (v ? el("time", { dateTime: T.dayOf(v), textContent: T.dayOf(v) }) : "");
      const filled = el("td", { className: "fit" }, day(e.filledAt));
      if (T.dayOf(e.lastFilledAt) !== T.dayOf(e.filledAt)) filled.title = `Last filled ${T.dayOf(e.lastFilledAt)}`;
      body.append(el("tr", { className: "app", data: { key } },
        el("td", {}, e.company || el("span", { className: "status", textContent: "(not found)" })), el("td", {}, e.role || el("span", { className: "status", textContent: "(not found)" })),
        el("td", { className: "fit", textContent: e.portal }), filled, el("td", { className: "fit" }, day(e.submittedAt)), el("td", { className: "fit" }, status), el("td", { className: "fit" }, link), el("td", { className: "fit" }, el("div", { className: "app-acts" }, note, del))));
      if (has && !open) body.append(el("tr", { className: "app-preview" }, el("td"), el("td", { colSpan: COLS.length }, el("div", { textContent: short(e.notes) }))));
      const notes = el("textarea", { value: e.notes, rows: 2, placeholder: "Notes (optional)", ariaLabel: `Notes on ${name}`, maxLength: 5000, data: { act: "notes", key } });
      notes.addEventListener("input", () => {
        typing.set(key, notes.value);
        nameNote(!!notes.value.trim());
        clearTimeout(noteTimer);
        noteTimer = setTimeout(saveNotes, 600);
      });
      notes.addEventListener("change", saveNotes);
      for (const x of [note, notes]) x.addEventListener("keydown", (ev) => {
        if (ev.key !== "Escape" || ev.isComposing || openNote !== key) return;
        ev.preventDefault();
        toggleNote(key);
      });
      body.append(el("tr", { className: "app-notes", id: `appNote${i}`, hidden: !open }, el("td", { colSpan: COLS.length + 1 }, notes)));
    }
    if (!rows.length) body.append(el("tr", {}, el("td", { colSpan: COLS.length + 1, className: "hint", textContent: list.length ? "No application matches." : "None yet. Filling an application adds it here." })));
    $("#appTable").replaceChildren(el("thead", {}, head), body);
    $("#appCount").textContent = rows.length === list.length ? plural(list.length) : `${rows.length} of ${plural(list.length)}`;
    $("#appDeleteAll").disabled = $("#appCsvOut").disabled = !list.length;
    if (at?.act) control(at.act, at.key)?.focus({ preventScroll: true });
  }
  function renderDel() {
    $("#appDeletedBox").hidden = !deleted.length;
    $("#appDeletedCount").textContent = String(deleted.length);
    $("#appDeleted").replaceChildren(...deleted.map((e) => {
      const days = Math.max(0, T.DELETED_DAYS - Math.floor((Date.now() - e.deletedAt) / 864e5));
      const back = el("button", { type: "button", className: "restore", textContent: "Restore" });
      back.addEventListener("click", () => restore([e]));
      const purge = el("button", { type: "button", className: "purge", textContent: "Delete permanently" });
      purge.addEventListener("click", () => write((s) => void (s.deleted = s.deleted.filter((x) => !sameDeleted(x, e)))));
      return el("tr", {}, el("td", { textContent: T.label(e) }), el("td", { textContent: cap(e.status || "") }), el("td", { className: "hint", style: "margin:0", textContent: `${e.reason || "deleted"}; ${days} day${days === 1 ? "" : "s"} left` }), el("td", { className: "del-actions" }, el("div", { className: "stack" }, back, purge)));
    }));
  }
  const sameDeleted = (a, b) => a.deletedAt === b.deletedAt && T.keyOf(a) === T.keyOf(b);

  // ---- reading and writing
  async function load() {
    const s = await chrome.storage.local.get(["applications", "applicationsDeleted"]);
    list = (Array.isArray(s.applications) ? s.applications : []).map((x) => T.clean(x)).filter(Boolean);
    deleted = T.pruneDeleted(s.applicationsDeleted);
    // Notes being typed stay as typed.
    for (const e of list) if (typing.has(T.keyOf(e))) e.notes = typing.get(T.keyOf(e));
    redraw();
    renderDel();
  }
  async function write(fn) {
    try {
      const r = await T.change(fn);
      await load();
      return r;
    } catch (e) {
      say(`Couldn't save: ${e?.message || e}`, true);
      return null;
    }
  }
  const edit = (key, fn) => write((s) => void (s.list = s.list.map((x) => (T.keyOf(x) === key ? fn(x) : x))));
  const typing = new Map(); // key -> notes not saved yet
  let noteTimer = 0;
  async function saveNotes() {
    clearTimeout(noteTimer);
    if (!typing.size) return;
    const now = [...typing];
    await write((s) => void (s.list = s.list.map((x) => (now.some(([k]) => k === T.keyOf(x)) ? { ...x, notes: now.find(([k]) => k === T.keyOf(x))[1] } : x))));
    for (const [k, v] of now) if (typing.get(k) === v) typing.delete(k);
  }
  document.addEventListener("visibilitychange", () => document.hidden && saveNotes());

  // ---- delete, undo, restore
  async function remove(keys, reason = "deleted by you") {
    await saveNotes();
    if (keys.includes(openNote)) openNote = "";
    const now = Date.now();
    const gone = await write((s) => {
      const out = s.list.filter((x) => keys.includes(T.keyOf(x))).map((x) => ({ ...x, deletedAt: now, reason }));
      s.list = s.list.filter((x) => !keys.includes(T.keyOf(x)));
      s.deleted = [...out, ...s.deleted];
      return out;
    });
    if (gone?.length) showUndo(gone.length === 1 ? "Application deleted." : `${plural(gone.length)} deleted.`, () => restore(gone), () => {});
  }
  // Back in the table; a job filled again in the meantime is merged with its older entry, never listed twice.
  const restore = (items) =>
    write((s) => {
      s.deleted = s.deleted.filter((x) => !items.some((y) => sameDeleted(x, y)));
      for (const { deletedAt, reason, ...e } of items) {
        const i = s.list.findIndex((x) => T.keyOf(x) === T.keyOf(e));
        if (i < 0) s.list.push(e);
        else s.list[i] = T.mergeEntry(s.list[i], e);
      }
    });
  $("#appDeleteAll").addEventListener("click", () => {
    if (list.length && confirm(`Delete all ${plural(list.length)}? They move to Recently deleted for ${T.DELETED_DAYS} days.`)) remove(list.map(T.keyOf), "deleted with Delete all");
  });

  // ---- CSV
  $("#appCsvOut").addEventListener("click", async () => {
    await saveNotes();
    const rows = [...list].sort((a, b) => (b.filledAt || "").localeCompare(a.filledAt || ""));
    const url = URL.createObjectURL(new Blob([T.toCsv(rows)], { type: "text/csv;charset=utf-8" }));
    el("a", { href: url, download: "application-autofill-applications.csv" }).click();
    URL.revokeObjectURL(url);
    say(`Exported ${plural(rows.length)}.`);
  });
  const dlg = $("#csvDlg");
  const FIELD = { ...Object.fromEntries(T.COLUMNS.map(([k, h]) => [k, h.toLowerCase()])), lastFilledAt: "date last filled" }; // (in older files)
  let csv = "";
  // Choosing a file only shows what it would do; nothing is written before Import.
  async function preview(text) {
    await saveNotes();
    let plan;
    try {
      plan = T.planCsv(text, list);
    } catch (e) {
      say(`That file can't be imported: ${e.message}.`, true);
      return;
    }
    csv = text;
    say("");
    const n = plan.add.length + plan.update.length;
    $("#csvCounts").textContent = `${plan.add.length} will be added, ${plan.update.length} updated, ${plan.same} already the same${plan.skipped.length ? `, ${plan.skipped.length} skipped` : ""}.`;
    const lines = [
      ...plan.add.map((e) => `Add: ${T.label(e)}`),
      ...plan.update.map((u) => `Update: ${T.label(u.from)} (${u.fields.map((f) => FIELD[f]).join(", ")})`),
      ...plan.skipped.map((x) => `Skipped, line ${x.line}: ${x.why}`),
      ...plan.ignored.map((x) => `Ignored, ${x}`),
    ];
    $("#csvList").replaceChildren(...lines.slice(0, 200).map((t) => el("li", { textContent: t })), ...(lines.length > 200 ? [el("li", { textContent: `and ${lines.length - 200} more` })] : []));
    $("#csvGo").disabled = !n;
    dlg.showModal();
    $("#csvCancel").focus();
  }
  $("#appCsvPick").addEventListener("click", () => $("#appCsvIn").click());
  $("#appCsvIn").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = ""; // the same file can be chosen again
    if (file) await preview(await file.text());
  });
  $("#csvCancel").addEventListener("click", () => dlg.close());
  $("#csvGo").addEventListener("click", async () => {
    $("#csvGo").disabled = true;
    // Planned again on what is stored now (a fill may have added one since the preview).
    const plan = await write((s) => {
      const p = T.planCsv(csv, s.list);
      s.list = T.applyPlan(s.list, p);
      const added = new Set(p.add.map(T.keyOf));
      s.deleted = s.deleted.filter((x) => !added.has(T.keyOf(x)));
      return p;
    });
    dlg.close();
    if (plan) say(`Imported: ${plan.add.length} added, ${plan.update.length} updated.`);
  });

  for (const s of T.STATUSES) $("#appFilter").append(new Option(cap(s), s));
  $("#appSearch").addEventListener("input", render);
  $("#appFilter").addEventListener("change", render);
  // A fill or a confirmation in another tab shows up here.
  chrome.storage.onChanged?.addListener((c, area) => {
    if (area === "local" && (c.applications || c.applicationsDeleted)) load();
  });
  globalThis.AAF_APPS = { load, saveNotes, preview, ready: load() };
})();
