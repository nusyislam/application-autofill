// Application Autofill: the application tracker's rules, with no dependencies (`globalThis.AAF_TRACK`). Loaded by every
// content-script entry (before tracker.js), by background.js (importScripts) and by options.html, so all three agree on
// what "the same job" is. Nothing here reads a page or talks to the network.
//
// Storage (chrome.storage.local only): `applications`, a list with one entry per job:
//   { company, role, url, portal, filledAt, lastFilledAt, submittedAt, status, notes }   (dates as ISO strings, "" = none)
// and `applicationsDeleted`, the same entries plus { deletedAt (ms), reason }, kept 30 days.
//
//   jobUrl(url)         { key, url, portal, company, role }: `key` is what makes two addresses the same job ("" = no job
//                       id in it); `url` the address without tracking params / apply steps; company / role as far as the
//                       address itself says (slugs). null when it isn't an http(s) address.
//   keyOf(entry)        its job key, else "text:<company>|<role>" for an entry with no usable address.
//   change(fn)          read, change and write both lists under one lock (the worker and an open Options page).
//   recordFill / markSubmitted / setStatus / mergeEntry   the changes themselves, on a plain list.
//   toCsv / parseCsv / planCsv                            the CSV file.
(() => {
  if (globalThis.AAF_TRACK) return;

  const STATUSES = ["filled", "submitted", "interviewing", "rejected", "offer"];
  const PORTALS = { workday: "Workday", greenhouse: "Greenhouse", ashby: "Ashby", lever: "Lever", gem: "Gem", icims: "iCIMS", rippling: "Rippling", workable: "Workable", yc: "YC Work at a Startup" };
  const DELETED_DAYS = 30;
  const norm = (s) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu, " ").trim();
  const str = (v, max = 500) => (typeof v === "string" || typeof v === "number" ? String(v).replace(/\u0000/g, "").trim().slice(0, max) : "");

  // ------------------------------------------------------------- job addresses
  // Query params known to say where a visitor came from, never which job it is. Anything not surely one is kept: a kept
  // tracking param costs a second row at worst, a dropped job id would make two jobs one.
  const TRACKING = /^(utm_.*|gh_src|src|source|ref|referrer|referer|referral|lever-(source|origin|via|referer|campaign|medium).*|trk|trkinfo|trackingid|jobboardsource|iis|iisn|_gl|_ga|fbclid|gclid|msclkid|mc_cid|mc_eid|igshid)$/i;
  // Also dropped from the addresses saved before 2026-12-21's narrower list (planCsv still finds those entries).
  const DROPPED_BEFORE = /^(sources|refs|lever-.*|trk.*|tracking.*|sourcetype|recruiter.*|codes|in_iframe|embed|mobile|needsredirect|hashed)$/i;
  const decode = (s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  };
  // "Software-Engineer--New-Grad" -> "Software Engineer New Grad"; an all-lowercase slug gets capitals.
  const fromSlug = (s) => {
    const t = decode(String(s || "")).replace(/[-_+\s]+/g, " ").trim();
    return t && t === t.toLowerCase() ? t.replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase()) : t;
  };
  // A board slug / tenant as a company name: "acme-labs-inc" -> "Acme Labs".
  const slugCompany = (s) => {
    let t = fromSlug(s);
    for (let was = ""; was !== t; ) [was, t] = [t, t.replace(/[\s,]+(inc|llc|ltd|co)\.?$/i, "")];
    return t;
  };
  // Never a company: the job's own title, or a word the page uses for itself.
  const NOT_COMPANY = /^(the )?((company )?careers?( (page|site|portal))?|jobs?( (board|page|openings?))?|open (positions?|roles)|apply( now| here)?|(job )?applications?( (form|submitted|received|confirmation))?|confirmation( page)?|submitted|success|thank you|thanks|company|logo|home|welcome|untitled)$/;
  const companyOk = (company, ...roles) => {
    const c = norm(company);
    return !!c && !NOT_COMPANY.test(c) && !roles.some((r) => norm(r) === c);
  };
  const LOCALE = /^[a-z]{2}-[a-z]{2}$/i;
  const UUID = /^[0-9a-f]{8}-[0-9a-f-]{20,}$/i;

  function toUrl(raw) {
    let s = String(raw ?? "").trim();
    if (!s) return null;
    // "jobs.lever.co/acme/123" pasted without its scheme; never "javascript:..." or any other scheme.
    if (!/^[a-z][a-z0-9+.-]*:/i.test(s) && /^[\w-]+(\.[\w-]+)+([/?#]|$)/.test(s)) s = `https://${s}`;
    try {
      const u = new URL(s);
      return /^https?:$/.test(u.protocol) && u.hostname ? u : null;
    } catch {
      return null;
    }
  }

  // Each portal's own address shapes. Returns { key, url, company, role }, or null when there's no job id in it.
  const READERS = {
    // /en-US/<site>/job/<location>/<Title_R123>/apply/applyManually (the location can differ for one job; "details" is
    // the search page's side panel); on myworkdaysite.com the path starts with /recruiting/<tenant>.
    workday(u, host, segs) {
      if (LOCALE.test(segs[0] || "")) segs = segs.slice(1);
      const i = segs.findIndex((s, n) => n > 0 && /^(job|details)$/i.test(s));
      if (i < 0) return null;
      const end = segs.findIndex((s, n) => n > i && /^apply/i.test(s));
      const job = segs.slice(i + 1, end < 0 ? undefined : end);
      const last = job[job.length - 1];
      if (!last) return null;
      const tenant = /myworkdaysite\.com$/.test(host) && segs[0] === "recruiting" ? segs[1] : /(^|\.)(www|wd\d+)\.myworkday\.com$/.test(host) ? segs[0] : host.split(".")[0];
      return {
        key: `${host}/${segs.slice(0, i).join("/")}/${last}`.toLowerCase(),
        url: `${u.origin}/${[...u.pathname.split("/").filter(Boolean).filter((s, n) => n === 0 && LOCALE.test(s)), ...segs.slice(0, i + 1), ...job].join("/")}`,
        company: slugCompany(tenant),
        role: fromSlug(decode(last).replace(/_[A-Za-z]{0,6}[-_]?\d[\w-]*$/, "")),
      };
    },
    // /<board>/jobs/<id>[/confirmation], and the embedded form /embed/job_app?for=<board>&token=<id>. Job ids are unique
    // across boards, so the embedded form, the board page and a company page's ?gh_jid=<id> are the same job.
    greenhouse(u, host, segs) {
      const eu = /\.eu\./.test(host) ? "eu/" : "";
      const at = segs.indexOf("jobs");
      const embed = segs[0] === "embed";
      const id = embed ? u.searchParams.get("token") : at >= 0 ? segs[at + 1] : u.searchParams.get("gh_jid");
      const board = embed ? u.searchParams.get("for") : at > 0 ? segs[at - 1] : "";
      if (!/^\d+$/.test(id || "")) return null;
      return { key: `greenhouse/${eu}${id}`, url: board ? `${u.origin}/${encodeURIComponent(board)}/jobs/${id}` : `${u.origin}/embed/job_app?token=${id}`, company: slugCompany(board), role: "" };
    },
    // /<company>/<uuid>[/application]
    ashby: (u, host, segs) => (UUID.test(segs[1] || "") ? { key: `ashby/${segs[1].toLowerCase()}`, url: `${u.origin}/${segs[0]}/${segs[1]}`, company: slugCompany(segs[0]), role: "" } : null),
    // /<company>/<uuid>[/apply | /thanks]
    lever: (u, host, segs) => (UUID.test(segs[1] || "") ? { key: `lever/${segs[1].toLowerCase()}`, url: `${u.origin}/${segs[0]}/${segs[1]}`, company: slugCompany(segs[0]), role: "" } : null),
    // /<company>/<id>
    gem: (u, host, segs) => (segs[1] ? { key: `gem/${segs[0].toLowerCase()}/${segs[1]}`, url: `${u.origin}/${segs[0]}/${segs[1]}`, company: slugCompany(segs[0]), role: "" } : null),
    // /jobs/<id>/<title>/<job | login | candidate | questions | ...>; some steps carry the id as a query param.
    icims(u, host, segs) {
      const at = segs.indexOf("jobs");
      const id = at >= 0 && /^\d+$/.test(segs[at + 1] || "") ? segs[at + 1] : ["jobId", "jobid", "job"].map((k) => u.searchParams.get(k)).find((v) => /^\d+$/.test(v || ""));
      if (!id) return null;
      const slug = at >= 0 && segs[at + 1] === id && segs[at + 3] ? segs[at + 2] : "";
      const company = host.split(".")[0].replace(/^(\w*careers|jobs|external|internal)-|-(careers|jobs)$/g, "");
      return { key: `${host}/jobs/${id}`, url: `${u.origin}/jobs/${id}/${slug ? slug + "/" : ""}job`, company: /^(careers|jobs)$/.test(company) ? "" : slugCompany(company), role: fromSlug(slug) };
    },
    // [/en-GB]/<company>/jobs/<id>[/apply]
    rippling(u, host, segs) {
      if (LOCALE.test(segs[0] || "") && segs[1] !== "jobs") segs = segs.slice(1);
      return segs[1] === "jobs" && segs[2] ? { key: `rippling/${segs[2].toLowerCase()}`, url: `${u.origin}/${segs.slice(0, 3).join("/")}`, company: slugCompany(segs[0]), role: "" } : null;
    },
    // /<company>/j/<shortcode>[/apply]
    workable(u, host, segs) {
      const at = segs.indexOf("j");
      const code = at >= 0 ? segs[at + 1] : "";
      return code ? { key: `workable/${code.toLowerCase()}`, url: `${u.origin}/${segs.slice(0, at + 2).join("/")}/`, company: at > 0 ? slugCompany(segs[at - 1]) : "", role: "" } : null;
    },
    yc(u, host, segs) {
      if (/workatastartup\.com$/.test(host)) return segs[0] === "jobs" && segs[1] ? { key: `yc/${segs[1].toLowerCase()}`, url: `${u.origin}/jobs/${segs[1]}`, company: "", role: "" } : null;
      return segs[0] === "companies" && segs[2] === "jobs" && segs[3] ? { key: `yc/${segs[3].toLowerCase()}`, url: `${u.origin}/${segs.slice(0, 4).join("/")}`, company: slugCompany(segs[1]), role: "" } : null;
    },
  };
  const portalOf = (host) =>
    /(^|\.)(myworkdayjobs|myworkday|myworkdaysite)\.com$/.test(host) ? "workday"
    : /(^|\.)greenhouse\.io$/.test(host) ? "greenhouse"
    : host === "jobs.ashbyhq.com" ? "ashby"
    : /^jobs(\.eu)?\.lever\.co$/.test(host) ? "lever"
    : host === "jobs.gem.com" ? "gem"
    : /(^|\.)icims\.com$/.test(host) ? "icims"
    : /(^|\.)rippling\.com$/.test(host) ? "rippling"
    : host === "apply.workable.com" ? "workable"
    : /(^|\.)(workatastartup|ycombinator)\.com$/.test(host) ? "yc"
    : "";

  function jobUrl(raw) {
    const u = toUrl(raw);
    if (!u) return null;
    const host = u.hostname.toLowerCase();
    const portal = portalOf(host);
    const segs = u.pathname.split("/").filter(Boolean);
    const got = portal ? READERS[portal](u, host, segs) : null;
    if (got) return { portal, ...got };
    // A company page around an embedded form: Greenhouse's and Ashby's own job id in the query is the job.
    const gh = u.searchParams.get("gh_jid");
    const ash = u.searchParams.get("ashby_jid");
    // Anything else (an address you typed into a CSV): the address without its tracking params, in a fixed order.
    const kept = [...u.searchParams].filter(([k]) => !TRACKING.test(k)).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    const q = kept.length ? `?${new URLSearchParams(kept)}` : "";
    const path = u.pathname.replace(/\/+$/, "");
    const hash = /^#!?\//.test(u.hash) ? u.hash : "";
    const generic = `${host.replace(/^www\./, "")}${path}${q}${hash}`;
    const key = /^\d+$/.test(gh || "") ? `greenhouse/${gh}` : UUID.test(ash || "") ? `ashby/${ash.toLowerCase()}` : portal ? "" : generic;
    return { portal, key, generic, url: `${u.origin}${path || "/"}${q}${hash}`, company: "", role: "" };
  }
  const keyOf = (e) => {
    const j = jobUrl(e?.url);
    return j ? j.key || j.generic : `text:${norm(e?.company)}|${norm(e?.role)}`;
  };
  // The key an entry saved with the older list would have for this address, or "" when it's no different.
  function oldKeyOf(e) {
    const u = toUrl(e?.url);
    if (!u) return "";
    const drop = [...new Set(u.searchParams.keys())].filter((k) => DROPPED_BEFORE.test(k));
    for (const k of drop) u.searchParams.delete(k);
    return drop.length ? keyOf({ url: u.href }) : "";
  }
  // The portal's own "thank you" address: Lever /<company>/<id>/thanks, Greenhouse .../confirmation. The others have none
  // we know of; their confirmation is read from the page's text.
  function confirmationUrl(raw) {
    const u = toUrl(raw);
    if (!u) return false;
    const p = portalOf(u.hostname.toLowerCase());
    return (p === "lever" && /\/thanks\/?$/.test(u.pathname)) || (p === "greenhouse" && /\/confirmation\/?$/.test(u.pathname));
  }

  // ------------------------------------------------------------- confirmation text
  // A sentence saying the application went through. STRONG: a full statement, wherever it is on the page. SHORT:
  // "Application submitted", a status word that candidate home pages also show beside other jobs, so it only counts in a
  // heading or a dialog / alert (tracker.js). Never a condition or a failure ("Once your application is submitted ...",
  // "could not be submitted").
  const STRONG = /^(many )?(thanks|thank you)( so much| very much)? for (applying|submitting (your|an|the) application|your application|completing (your|the) application)\b|\b(your|the) (job )?application (has been|was|is|has now been|is now)? ?(successfully )?(submitted|received|sent|complete)\b|\byou( have| ve)? (just )?(successfully )?(submitted|completed|sent) (your|an|the) application\b|\bwe( have| ve)? (successfully )?(received|got) your (job )?application\b|\byou( have| ve)? successfully applied\b/;
  const SHORT = /^(success )?(job )?application (has been |was |is )?(successfully )?(submitted|received|sent|complete)( successfully)?$/;
  const NOT_YET = /\b(once|after|when|whenever|if|until|before|unless|not|cannot|can t|cant|couldn t|couldnt|wasn t|wasnt|hasn t|hasnt|error|failed|failure|already|as soon as)\b|\b(will|to|must|can|should|may) be (successfully )?(submitted|received|sent|complete)/;
  const plain = (s) => String(s || "").toLowerCase().replace(/[’']/g, " ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  function confirmText(text, { short = false } = {}) {
    for (const raw of String(text || "").split(/[.!?\n]+/)) {
      const s = plain(raw);
      if (!s || s.length > 300) continue;
      const m = STRONG.exec(s);
      // "Thank you for applying to Acme, we'll be in touch if ..." is a confirmation whatever follows it.
      if (m && ((m.index === 0 && /^(many )?(thanks|thank you)/.test(s)) || !NOT_YET.test(s))) return raw.trim();
      if (short && SHORT.test(s) && !NOT_YET.test(s)) return raw.trim();
    }
    return "";
  }

  // ------------------------------------------------------------- entries
  const iso = (v) => {
    if (v === "" || v == null) return "";
    const d = new Date(v);
    return isNaN(d) || d.getFullYear() < 1990 || d.getFullYear() > 2200 ? "" : d.toISOString();
  };
  const two = (n) => String(n).padStart(2, "0");
  // The local calendar day of a stored date, YYYY-MM-DD ("" = none).
  const dayOf = (v) => {
    const s = iso(v);
    if (!s) return "";
    const d = new Date(s);
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  };
  const SYNONYMS = { applied: "submitted", sent: "submitted", interview: "interviewing", interviews: "interviewing", declined: "rejected", rejection: "rejected", offered: "offer" };
  const statusOf = (v) => {
    const s = norm(v);
    return STATUSES.includes(s) ? s : SYNONYMS[s] || "";
  };
  // A well-formed entry from anything (a page, a backup, a CSV row); null when it names no job at all. Only http(s)
  // addresses are kept.
  function clean(e) {
    if (!e || typeof e !== "object") return null;
    const j = jobUrl(e.url);
    const out = {
      company: str(e.company, 200), role: str(e.role, 300), url: j ? j.url : "", portal: str(e.portal, 60) || PORTALS[j?.portal] || "",
      filledAt: iso(e.filledAt), lastFilledAt: iso(e.lastFilledAt) || iso(e.filledAt), submittedAt: iso(e.submittedAt),
      status: statusOf(e.status) || (iso(e.submittedAt) ? "submitted" : "filled"), notes: str(e.notes, 5000),
    };
    return out.url || out.company || out.role ? out : null;
  }
  const label = (e) => `${e.company || "(company not found)"} / ${e.role || "(role not found)"}`;
  const find = (list, key) => list.findIndex((x) => keyOf(x) === key);

  // A fill: a new job is added; a job already there only gets its last-filled date.
  function recordFill(list, entry, now = Date.now()) {
    const e = clean({ ...entry, filledAt: now, lastFilledAt: now, submittedAt: "", status: "filled", notes: "" });
    if (!e) return null;
    const i = find(list, keyOf(e));
    if (i < 0) {
      list.push(e);
      return { added: true, entry: e };
    }
    list[i] = { ...list[i], lastFilledAt: iso(now) };
    return { added: false, entry: list[i] };
  }
  // A status you pick in Options. Submitted gets today's date when it has none; back to filled = not submitted after all.
  function setStatus(e, status, now = Date.now()) {
    if (!STATUSES.includes(status)) return e;
    const out = { ...e, status };
    if (status === "submitted" && !out.submittedAt) out.submittedAt = iso(now);
    if (status === "filled") out.submittedAt = "";
    return out;
  }
  // "Mark submitted" / a confirmation page: only a filled entry changes status; a later one (interviewing ...) keeps it.
  function markSubmitted(list, key, now = Date.now()) {
    const i = find(list, key);
    if (i < 0) return null;
    const was = list[i];
    if (was.status === "filled") list[i] = setStatus(was, "submitted", now);
    else if (!was.submittedAt) list[i] = { ...was, submittedAt: iso(now) };
    return { entry: list[i], changed: list[i] !== was };
  }
  // A toast's Undo: only a submitted entry goes back; a later status stays. `before` = { status, submittedAt } as they were
  // when it was marked, restored exactly; without it, back to filled with no date.
  function undoSubmitted(list, key, before) {
    const i = find(list, key);
    if (i < 0) return null;
    const was = list[i];
    const st = statusOf(before?.status);
    if (was.status === "submitted") list[i] = st && st !== "submitted" ? { ...was, status: st, submittedAt: iso(before.submittedAt) } : setStatus(was, "filled");
    return { entry: list[i], changed: list[i] !== was };
  }
  // Entries saved with the role as their company (Rippling, before the company sources were checked): the company the
  // address names instead. Returns what it found, [{ entry, from, to }], `to` "" when the address names none (left as is).
  function repairCompanies(list) {
    const out = [];
    list.forEach((e, i) => {
      if (!norm(e.company) || norm(e.company) !== norm(e.role)) return;
      const co = jobUrl(e.url)?.company;
      const to = companyOk(co, e.role) ? co : "";
      if (to) list[i] = { ...e, company: to };
      out.push({ entry: list[i], from: e.company, to });
    });
    return out;
  }
  // The same job from a backup (or a restored one): yours win, its values fill your blanks, the earliest first fill and
  // the latest last fill count, and a status past "filled" beats an untouched "filled".
  function mergeEntry(mine, theirs) {
    const out = { ...mine };
    for (const k of ["company", "role", "url", "portal", "notes", "submittedAt"]) if (!out[k] && theirs[k]) out[k] = theirs[k];
    if (theirs.filledAt && (!out.filledAt || theirs.filledAt < out.filledAt)) out.filledAt = theirs.filledAt;
    if (theirs.lastFilledAt && (!out.lastFilledAt || theirs.lastFilledAt > out.lastFilledAt)) out.lastFilledAt = theirs.lastFilledAt;
    if (out.status === "filled" && theirs.status !== "filled") out.status = theirs.status;
    return out;
  }
  const same = (a, b) => ["company", "role", "url", "portal", "filledAt", "lastFilledAt", "submittedAt", "status", "notes"].every((k) => (a[k] || "") === (b[k] || ""));
  const pruneDeleted = (list, now = Date.now()) => (Array.isArray(list) ? list : []).filter((x) => x && now - (x.deletedAt || 0) < DELETED_DAYS * 864e5);

  // ------------------------------------------------------------- storage
  // One change at a time: the worker (a fill, a confirmation) and an open Options page read and write the same lists.
  let chain = Promise.resolve();
  const queued = (fn) => {
    const run = chain.then(fn);
    chain = run.catch(() => {});
    return run;
  };
  async function locked(fn) {
    const locks = globalThis.navigator?.locks;
    if (!locks?.request) return queued(fn);
    let ran = false;
    try {
      return await locks.request("aaf-applications", () => ((ran = true), fn()));
    } catch (e) {
      if (ran) throw e; // the change itself failed
      return queued(fn); // no lock manager here (an opaque origin)
    }
  }
  const listOf = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);
  // fn({ list, deleted }) may change both in place or return new ones; its own `result` is returned.
  const change = (fn) =>
    locked(async () => {
      const s = await chrome.storage.local.get(["applications", "applicationsDeleted"]);
      const st = { list: listOf(s.applications), deleted: listOf(s.applicationsDeleted) };
      const result = await fn(st);
      await chrome.storage.local.set({ applications: st.list, applicationsDeleted: pruneDeleted(st.deleted) });
      return result;
    });

  // ------------------------------------------------------------- CSV
  // UTF-8 with a BOM (Excel reads it as UTF-8), CRLF, RFC 4180 quoting. A cell a spreadsheet would run as a formula
  // (= + - @, or a tab / line break before one's place) gets a leading apostrophe, taken off again on import; a cell that
  // already starts with apostrophes before such a character gets one more, so every value survives the round trip.
  // Job URL is the normalized address the list is deduplicated by (no tracking params, no apply step), so another tool can
  // match jobs by it. The names and their order are what such a tool reads: don't change them. Files exported before this
  // order (with "Date last filled") still import: columns are found by name.
  const COLUMNS = [["company", "Company"], ["role", "Role"], ["url", "Job URL"], ["portal", "Portal"], ["filledAt", "Date filled"], ["submittedAt", "Date submitted"], ["status", "Status"], ["notes", "Notes"]];
  const cell = (v) => {
    let s = String(v ?? "");
    if (/^'*[=+\-@\t\r\n]/.test(s)) s = `'${s}`;
    return /[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const uncell = (s) => (/^'+[=+\-@\t\r\n]/.test(s) ? s.slice(1) : s);
  const toCsv = (list) =>
    "\uFEFF" + [COLUMNS.map(([, h]) => h), ...list.map((e) => COLUMNS.map(([k]) => (/At$/.test(k) ? dayOf(e[k]) : k === "url" ? jobUrl(e.url)?.url : e[k])))].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";

  // The file's rows as arrays of cells, each with its line number. Quoted cells may hold separators, quotes and line
  // breaks. The separator is the header line's (a comma; Excel saves semicolons in some regions). Throws on an unclosed quote.
  function parseCsv(text) {
    const s = String(text ?? "").replace(/^\uFEFF/, "");
    const head = s.split(/\r?\n|\r/)[0].replace(/"[^"]*"/g, "");
    const sep = [",", ";", "\t"].sort((a, b) => head.split(b).length - head.split(a).length)[0];
    const rows = [];
    let row = [];
    let cur = "";
    let quoted = false;
    let line = 1;
    let start = 1;
    const endCell = () => (row.push(cur), (cur = ""));
    const endRow = () => {
      endCell();
      if (row.some((c) => c.trim())) rows.push(Object.assign(row, { line: start }));
      row = [];
    };
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      const brk = c === "\n" || c === "\r";
      if (brk && !(c === "\r" && s[i + 1] === "\n")) line++;
      if (quoted) {
        if (c === '"' && s[i + 1] === '"') (cur += '"'), i++;
        else if (c === '"') quoted = false;
        else cur += c;
      } else if (c === '"' && cur === "") quoted = true;
      else if (c === sep) endCell();
      else if (brk) {
        if (c === "\r" && s[i + 1] === "\n") i++, line++;
        endRow();
        start = line;
      } else cur += c;
    }
    if (quoted) throw new Error(`a quoted cell that starts in the row at line ${start} is never closed`);
    if (cur || row.length) endRow();
    return rows;
  }
  // YYYY-MM-DD, or the M/D/YYYY Excel turns it into (D/M when the first number can't be a month). Noon, local time.
  function csvDate(v) {
    const s = String(v || "").trim();
    let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/.exec(s);
    let y, mo, d;
    if (m) [y, mo, d] = [+m[1], +m[2], +m[3]];
    else if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?:[ T].*)?$/.exec(s))) {
      [mo, d, y] = [+m[1], +m[2], +m[3] < 100 ? 2000 + +m[3] : +m[3]];
      if (mo > 12) [mo, d] = [d, mo];
    } else return "";
    const t = new Date(y, mo - 1, d, 12);
    return t.getMonth() === mo - 1 && t.getDate() === d ? iso(t) : "";
  }
  const HEADERS = {
    company: /^(company|company name|employer|organi[sz]ation)$/, role: /^(role|role title|title|job title|position|job)$/, portal: /^(portal|site|source|ats)$/,
    url: /^(job url|url|link|job link|posting|job posting)$/, filledAt: /^(date filled|filled|date first filled|first filled|date added|date)$/, lastFilledAt: /^(date last filled|last filled)$/,
    submittedAt: /^(date submitted|submitted|submitted on|date applied|applied|applied on)$/, status: /^(status|stage)$/, notes: /^(notes?|comments?)$/,
  };
  // What importing the file would do to `list`: { add: [entry], update: [{ key, entry, fields, status }], same,
  // skipped: [{ line, why }], ignored: [text] }. A row's non-empty cells win over yours; an empty cell never clears one.
  // Rows for the same job inside the file are one entry. Throws with a readable message when it isn't such a file.
  function planCsv(text, list, now = Date.now()) {
    const rows = parseCsv(text);
    if (!rows.length) throw new Error("the file is empty");
    const cols = rows[0].map((h) => Object.keys(HEADERS).find((k) => HEADERS[k].test(norm(h))) || "");
    if (!cols.includes("url") && !(cols.includes("company") && cols.includes("role"))) throw new Error('its first row needs a "Job URL" column, or "Company" and "Role"');
    const mine = new Map(list.map((e) => [keyOf(e), e]));
    const work = new Map(); // key -> { base (yours, or null), entry, fields }
    const taken = new Set();
    const urlAt = cols.indexOf("url");
    const rowKeys = new Set(rows.slice(1).map((r) => keyOf({ url: uncell(r[urlAt] ?? "").trim() })));
    const skipped = [];
    const ignored = [];
    for (const r of rows.slice(1)) {
      const got = {};
      cols.forEach((k, i) => k && !got[k] && (got[k] = uncell(r[i] ?? "").trim()));
      if (got.url && !jobUrl(got.url)) {
        ignored.push(`line ${r.line}: "${got.url.slice(0, 60)}" isn't a web address`);
        got.url = "";
      }
      for (const k of ["filledAt", "lastFilledAt", "submittedAt"]) {
        if (!got[k]) continue;
        const d = csvDate(got[k]);
        if (!d) ignored.push(`line ${r.line}: "${got[k].slice(0, 40)}" isn't a date`);
        got[k] = d;
      }
      if (got.status) {
        const st = statusOf(got.status);
        if (!st) ignored.push(`line ${r.line}: "${got.status.slice(0, 40)}" isn't a status`);
        got.status = st;
      }
      if (!got.url && !(got.company && got.role)) {
        skipped.push({ line: r.line, why: "no job URL, and no company and role" });
        continue;
      }
      const j = jobUrl(got.url);
      const key = keyOf(got);
      let w = work.get(key);
      if (!w) {
        let base = mine.get(key) || null;
        // Saved with the older, shorter address: it's that entry (once), which gets its full address back.
        const was = base ? null : mine.get(oldKeyOf(got));
        const full = !!was && !taken.has(was) && !rowKeys.has(keyOf(was));
        if (full) taken.add((base = was));
        w = { key: base ? keyOf(base) : key, base, entry: base ? { ...base, ...(full && { url: j.url }) } : null, fields: new Set(full ? ["url"] : []) };
        work.set(key, w);
      }
      if (!w.entry) {
        w.entry = clean(got);
        continue;
      }
      // Your address stays (it's the same job); a day that's already yours keeps your exact time.
      for (const k of ["company", "role", "portal", "notes", "status", "filledAt", "lastFilledAt", "submittedAt"]) {
        const v = got[k];
        if (!v) continue;
        const cur = w.entry[k] || "";
        if (/At$/.test(k) ? dayOf(v) === dayOf(cur) : v === cur.trim().replace(/\r\n?/g, "\n") || v.replace(/\r\n?/g, "\n") === cur.trim().replace(/\r\n?/g, "\n")) continue;
        w.entry[k] = v;
        w.fields.add(k);
      }
      if (j && !w.entry.url) w.entry.url = j.url;
    }
    const out = { add: [], update: [], same: 0, skipped, ignored };
    for (const w of work.values()) {
      if (!w.base) out.add.push(w.entry);
      else if (w.fields.size) out.update.push({ key: w.key, entry: clean(w.entry), fields: [...w.fields], from: w.base });
      else out.same++;
    }
    return out;
  }
  const applyPlan = (list, plan) => [...list.map((e) => plan.update.find((u) => u.key === keyOf(e))?.entry || e), ...plan.add];

  globalThis.AAF_TRACK = {
    STATUSES, PORTALS, DELETED_DAYS, COLUMNS, norm, jobUrl, keyOf, confirmationUrl, confirmText, clean, label, dayOf, statusOf,
    recordFill, setStatus, markSubmitted, undoSubmitted, repairCompanies, companyOk, mergeEntry, same, pruneDeleted, change, toCsv, parseCsv, planCsv, applyPlan,
  };
})();
