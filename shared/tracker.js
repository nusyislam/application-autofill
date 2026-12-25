// Application Autofill: the application tracker's page side. After a fill it tells background.js which job this is
// (company, role, address, portal), and background.js keeps one entry per job in chrome.storage.local (`applications`,
// see shared/trackrules.js). It only reads what is on the page and in its address: never a request of its own, nothing
// for Claude.
//
// - `AAF.trackFill(stats)` (main.js, end of every fill): adds the job, or updates its last-filled date. Logged
//   `tracker: added <company> / <role>` / `tracker: updated ...`. Returns { key, status, submittedAt }, for the
//   Done toast's "Mark submitted" button or its "submitted" line.
// - `AAF.watchSubmission()` (main.js, at load): your click on the page's own submit button arms a watch (sessionStorage,
//   10 minutes, so it survives the page change); the entry is marked submitted only when the page then says so: the
//   portal's confirmation address, or a sentence like "Thank you for applying" that wasn't there before the click. A click
//   alone never marks anything. Then the submitted toast, unless the Done toast is still there to say it.
(() => {
  const AAF = globalThis.AAF;
  if (!AAF.once("tracker")) return;
  const T = globalThis.AAF_TRACK;
  const { dbg, norm } = AAF;
  const JOB = "aaf-track-job"; // sessionStorage: this tab's job, for steps whose address has no job id
  const ARMED = "aaf-track-armed"; // sessionStorage: { key, at, doc, had } since your submit click
  const JOB_MS = 2 * 3600e3;
  const ARM_MS = 10 * 60e3;
  const docId = `${Date.now()}-${Math.random()}`;

  const get = (k) => {
    try {
      return JSON.parse(sessionStorage.getItem(k) || "null");
    } catch {
      return null;
    }
  };
  const put = (k, v) => {
    try {
      if (v) sessionStorage.setItem(k, JSON.stringify(v));
      else sessionStorage.removeItem(k);
    } catch {}
  };
  const send = async (msg) => {
    try {
      return await chrome.runtime.sendMessage(msg);
    } catch {
      return null;
    }
  };

  // ------------------------------------------------------------- which job
  // The page's address (AAF_TEST_URL, main world only, stands in for it in fixtures), else the job page around the form's
  // iframe when that is readable (iCIMS: same origin).
  function here() {
    const urls = [globalThis.AAF_TEST_URL || location.href];
    try {
      if (parent !== window) urls.push(parent.location.href);
    } catch {}
    const jobs = urls.map((u) => T.jobUrl(u)).filter(Boolean);
    return jobs.find((j) => j.key) || jobs[0] || null;
  }
  // The address's own job id, else the job this tab was last on (a later step without the id in its address).
  function currentJob() {
    const j = here();
    if (!j) return null; // not a web page (a local file)
    const host = (u) => new URL(u).hostname;
    if (j.key) {
      const kept = get(JOB);
      const same = kept?.key === j.key;
      const job = { key: j.key, url: j.url, portal: j.portal, company: j.company || (same && kept.company) || "", role: j.role || (same && kept.role) || "", at: Date.now() };
      put(JOB, job);
      return job;
    }
    const kept = get(JOB);
    return kept && Date.now() - kept.at < JOB_MS && host(kept.url) === host(j.url) ? kept : { key: "", url: j.url };
  }

  // ------------------------------------------------------------- company and role
  const flat = (s) => norm(s).replace(/ /g, "");
  const tidy = (s) => String(s || "").replace(/\s+/g, " ").trim();
  const NOT_ROLE = /^(apply|apply now|apply for this (job|position|role)|(job )?application( form)?|submit your application|ready to apply|my (information|experience)|careers?|jobs?|search jobs|open positions|welcome.*|sign in|log ?in|create (an )?account|candidate (home|profile)|thank you.*|workday|personal information|review)$/;
  // "Job Application for <role> at <company>" (Greenhouse), "<role> @ <company>" (Ashby), "<company> - <role>" (Lever),
  // "<role> - <company>" (Workable, Rippling, Gem). In the dashed ones the end that is the company the address names is
  // the company, whatever the order.
  // `role` = the title read elsewhere: the other end of a dashed title is then the company, and a title with neither is no
  // source. "<company> | Careers" and "Careers at <company>" name only the company.
  function fromTitle(portal, names, role = "") {
    const t = tidy(document.title);
    const m = /^job application for (.+) at (.+)$/i.exec(t) || /^(.+) @ (.+)$/.exec(t);
    if (m) return { role: m[1], company: m[2] };
    const own = /^(?:careers|jobs|open positions|work) (?:at|with) (.+)$/i.exec(t);
    if (own) return { company: own[1] };
    let parts = t.split(/\s+[-–—|]\s+/);
    const kept = parts.filter((x) => T.companyOk(x));
    if (kept.length < parts.length) {
      if (kept.length === 1 && flat(kept[0]) !== flat(role) && parts.some((x) => /^(company )?(careers?|jobs?)( (page|site|board))?$/i.test(x))) return { company: kept[0] };
      parts = kept;
    }
    if (parts.length < 2) return {};
    const join = (x) => x.join(" - ");
    const first = { company: parts[0], role: join(parts.slice(1)) };
    const end = parts[parts.length - 1];
    const last = { company: end, role: join(parts.slice(0, -1)) };
    if (role) {
      if (flat(last.role) === flat(role)) return last;
      if (flat(first.role) === flat(role)) return first;
    }
    const exact = (x) => names.some((n) => flat(n) === flat(x));
    const loose = (x) => names.some((n) => AAF.sameCompany?.(n, x));
    for (const is of [exact, loose]) {
      if (is(end)) return last;
      if (is(parts[0])) return first;
    }
    if (role) return {};
    return portal === "lever" ? first : /^(workable|rippling|gem)$/.test(portal) ? last : {};
  }
  // The company's logo in the page's header: its alt text without "logo". Not a footer's ("Powered by ...").
  function logoName() {
    for (const img of document.querySelectorAll("img[alt], svg[aria-label]")) {
      const alt = tidy(img.getAttribute("alt") || img.getAttribute("aria-label"));
      const box = img.closest('header, [role="banner"], [class*="logo" i], [id*="logo" i], [data-ui*="logo" i], [data-testid*="logo" i], [data-automation-id*="logo" i]');
      if (!box || (!/\blogo\b/i.test(alt) && !box.matches('[class*="logo" i], [id*="logo" i], [data-ui*="logo" i], [data-testid*="logo" i], [data-automation-id*="logo" i]')) || img.closest("form, footer, [class*='footer' i]") || !AAF.visible(img)) continue;
      const name = tidy(alt.replace(/^(the )?(company )?logo (of|for) /i, "").replace(/['’]s (company )?logo$/i, "").replace(/\s*[-|]?\s*\b(company )?logo( image)?$/i, "")).replace(/^(company )?logo$/i, "");
      if (name && name.length <= 60 && T.companyOk(name) && !/^(image|banner|header|icon|back)\b/i.test(name)) return name;
    }
    return "";
  }
  // The role: the job header, JSON-LD, the page title, the address. A header that shares no word with the role in the
  // address ("My Information"), or that is the company the address names, isn't the role.
  // The company: JSON-LD, the page's own company element (the adapter's, else the header logo), og:site_name, the page
  // title, the address. Never the role itself, a word like "Careers", or the portal's own name (unless it is the board's);
  // such a value is logged and the next source is asked.
  function companyAndRole(job) {
    const names = [job.company, ...(AAF.pageCompanies?.() || [])].filter(Boolean);
    let head = {};
    try {
      head = AAF.adapter?.jobMeta?.() || {};
    } catch (e) {
      dbg(`tracker: the job header couldn't be read (${e.message})`);
    }
    const ld = AAF.jobFromLD?.(document) || {};
    const words = new Set(norm(job.role).split(" ").filter((w) => w.length > 2));
    const okRole = (s) => s && s.length <= 200 && !NOT_ROLE.test(norm(s)) && (!job.company || flat(s) !== flat(job.company)) && (!words.size || norm(s).split(" ").some((w) => words.has(w)));
    const pick = (list, ok) => list.map(([from, v]) => [from, tidy(v)]).find(([from, v]) => ok(v, from)) || ["", ""];
    const known = [["job header", head.role], ["JSON-LD", ld.title]];
    const title = fromTitle(job.portal, names, pick([...known, ["address", job.role]], okRole)[1]);
    const [roleFrom, role] = pick([...known, ["page title", title.role], ["address", job.role]], okRole);
    const portalName = new RegExp(`^(${job.portal}|${norm(T.PORTALS[job.portal] || job.portal)})( (ats|recruiting|hr|hire))?$`);
    const okCo = (s, from) => {
      if (!s) return false;
      const why = s.length > 100 ? "too long" : !T.companyOk(s) ? "a generic word" : !T.companyOk(s, role, ld.title) ? "the role title" : job.portal && portalName.test(norm(s)) && flat(s) !== flat(job.company) ? "the portal's own name" : "";
      if (why) dbg(`tracker: company "${s.slice(0, 60)}" from the ${from} not used (${why})`);
      return !why;
    };
    const site = document.querySelector('meta[property="og:site_name"], meta[name="og:site_name"]')?.content;
    const [coFrom, company] = pick([["JSON-LD", ld.company], ["page's company element", head.company || logoName()], ["og:site_name", site], ["page title", title.company], ["address", job.company], ["page", (names[names.length - 1] || "").replace(/(^| )\S/g, (c) => c.toUpperCase())]], okCo);
    return { role, company, roleFrom, coFrom };
  }

  async function trackFill(stats) {
    try {
      const job = currentJob();
      if (!job || !AAF.alive()) return null;
      if (!job.key) {
        dbg("tracker: not added: no job id in this page's address");
        return null;
      }
      if (!(stats.filled + stats.kept)) {
        dbg("tracker: not added: nothing was filled");
        return null;
      }
      const m = companyAndRole(job);
      const r = await send({ type: "TRACK_FILL", entry: { company: m.company, role: m.role, url: job.url, portal: T.PORTALS[AAF.adapter?.name] || "" } });
      if (!r?.entry) {
        dbg(`tracker: couldn't save this application${r?.error ? ` (${r.error})` : ""}`);
        return null;
      }
      if (r.added) {
        if (!m.role) dbg("tracker: role title not found on this page (header, JSON-LD, page title, address), left blank");
        if (!m.company) dbg("tracker: company not found on this page, left blank");
        dbg(`tracker: added ${T.label(r.entry)} (${[m.coFrom && `company from the ${m.coFrom}`, m.roleFrom && `role from the ${m.roleFrom}`, r.entry.portal].filter(Boolean).join(", ")})`);
      } else dbg(`tracker: updated ${T.label(r.entry)} (last filled ${T.dayOf(r.entry.lastFilledAt)}; status ${r.entry.status})`);
      return { key: job.key, status: r.entry.status, submittedAt: r.entry.submittedAt };
    } catch (e) {
      dbg(`tracker: failed: ${e.message}`); // never in the way of the fill's own result
      return null;
    }
  }

  // ------------------------------------------------------------- submitted
  // Sentences on the page that say the application went through. Short status words ("Application submitted") only as a
  // heading or in a dialog / alert, never in a list or table (a candidate home page lists other jobs' statuses).
  function confirmations() {
    const out = new Set();
    for (const l of (document.body?.innerText || "").split("\n")) {
      const s = T.confirmText(l);
      if (s) out.add(s);
    }
    for (const el of document.querySelectorAll('h1, h2, h3, h4, [role="heading"], [role="alert"], [role="status"], [role="dialog"], [role="alertdialog"]')) {
      if (el.closest('table, ul, ol, [role="table"], [role="grid"], [role="list"]') || !AAF.visible(el)) continue;
      const s = T.confirmText(el.innerText, { short: true });
      if (s) out.add(s);
    }
    return [...out];
  }
  // Why this page counts as the confirmation for the armed click, or "".
  function confirmed(a) {
    const cur = here();
    if (cur?.key && cur.key !== a.key) return ""; // another job's page
    if (T.confirmationUrl(globalThis.AAF_TEST_URL || location.href)) return "the portal's confirmation page";
    const seen = confirmations();
    if (a.doc === docId) {
      const s = seen.find((x) => !a.had.includes(x));
      return s ? `"${s.slice(0, 100)}"` : "";
    }
    // A new page: the application form must be gone (a rejected submit shows it again).
    return seen.length && !AAF.adapter.isFormPage() ? `"${seen[0].slice(0, 100)}"` : "";
  }
  let timer = 0;
  let saving = false;
  async function check() {
    if (saving) return false;
    const a = get(ARMED);
    if (!a || !AAF.alive()) {
      clearInterval(timer);
      timer = 0;
      return false;
    }
    if (Date.now() - a.at > ARM_MS) {
      put(ARMED, null);
      dbg("tracker: no confirmation page within 10 minutes of your submit click; the status stays as it is");
      return false;
    }
    const why = confirmed(a);
    if (!why) return false;
    saving = true;
    const r = await send({ type: "TRACK_SUBMIT", key: a.key, by: "page", clickAt: a.at });
    saving = false;
    if (!r || r.error) {
      // Not saved (the worker was restarting): the next check tries again.
      if (!a.failed) skipped("not saved yet, trying again");
      if (!a.failed) put(ARMED, { ...a, failed: true });
      return false;
    }
    put(ARMED, null);
    if (!r.entry) dbg(`tracker: submission confirmed (${why}), but this job isn't in the tracker (never filled here): nothing marked`);
    else if (r.changed) dbg(`tracker: submission confirmed after your submit click (${why}): ${T.label(r.entry)} marked submitted`);
    else if (r.undone) dbg(`tracker: submission confirmed (${why}), but you undid it for ${T.label(r.entry)}: not marked again`);
    else dbg(`tracker: submission confirmed (${why}); ${T.label(r.entry)} already is ${r.entry.status}`);
    await afterMark(r);
    return true;
  }

  // ------------------------------------------------------------- the submitted toast
  // A job just marked submitted by the page, with the Done toast no longer on screen: a small toast with an Undo
  // (donetoast.js AAF_SUBMITTED_TOAST). background.js hands out the notice (`r.notice`) once the list is saved, and keeps
  // it for the tab's next page until the toast has been seen.
  const skipped = (why) => dbg(`submitted toast: skipped (${why})`);
  const inFrame = window.top !== window;
  async function showSubmitted(n) {
    let r = "";
    // The Done toast of an embedded form is in the top page, or in this frame when the top page couldn't take it.
    if (!inFrame || document.getElementById("aaf-done-toast")) r = globalThis.AAF_SUBMITTED_TOAST(n);
    else r = (await send({ type: "TRACK_NOTICE_TOP", data: n }))?.result || globalThis.AAF_SUBMITTED_TOAST(n, { frame: true });
    if (r === "shown") dbg(`submitted toast: shown: ${n.name || "(no company or role)"}`);
    else skipped(r);
  }
  async function afterMark(r) {
    if (r.notice) await showSubmitted(r.notice);
    else skipped(!r.entry ? "not a job you filled here" : r.undone ? "you undid it for this job" : r.was ? "another page of this tab has it" : `the status didn't change: ${r.entry.status}`);
  }
  // At load: one left over from the page before.
  async function leftOver() {
    if (inFrame && (innerWidth < 200 || innerHeight < 100)) return; // a frame nobody sees
    const r = await send({ type: "TRACK_NOTICE" });
    if (r?.notice) await showSubmitted(r.notice);
    else if (r?.expired) skipped("expired: more than 2 minutes since it was marked");
  }
  const poll = () => (timer ||= setInterval(check, 1500));
  const NOT_SUBMIT = /^(next|continue|save\b.*|back|previous|search|cancel|upload|attach|remove|add\b.*|delete|edit|log ?in|sign ?in|sign ?up|create (an )?account|close)$/;
  async function arm(el) {
    const b = el?.closest?.('button, input[type="submit"], [role="button"]');
    if (AAF.filling || AAF.adapter.passiveFrame?.() || !AAF.adapter.isFormPage() || (b && NOT_SUBMIT.test(norm(b.innerText || b.value || "")))) return;
    const job = currentJob();
    if (!job?.key) return;
    const was = get(ARMED);
    // A second click while the first one's confirmation is already showing.
    if (was?.key === job.key && was.doc === docId && confirmed(was)) return void check();
    put(ARMED, { key: job.key, at: Date.now(), doc: docId, had: confirmations() });
    if (!(was?.key === job.key && was.doc === docId)) dbg("tracker: you clicked submit; it's marked submitted only if a confirmation page follows");
    poll();
  }
  // A portal whose job page itself says you applied (the adapter's `appliedShown()`: YC's apply button turns into an
  // inactive "Applied" once the note is sent). Seen on two checks in a row on the same job's address (the site changes
  // pages without a reload), a tracked job still "filled" becomes submitted; once per job and page load, so an Undo stays.
  // Never adds a job.
  const appliedDone = new Set();
  const wasOff = new Set();
  let appliedOn = "";
  async function checkApplied() {
    const key = here()?.key;
    if (!key || appliedDone.has(key)) return;
    if (!AAF.adapter.appliedShown()) {
      appliedOn = "";
      wasOff.add(key);
      return;
    }
    if (appliedOn !== key) return void (appliedOn = key);
    appliedDone.add(key);
    const says = `${T.PORTALS[AAF.adapter.name].split(" ")[0]} shows Applied${wasOff.has(key) ? "" : " (already when this page opened)"}`;
    const st = await send({ type: "TRACK_STATUS", key });
    const r = st?.status === "filled" ? await send({ type: "TRACK_SUBMIT", key, by: "page" }) : null;
    if (!st || st.error || (st.status === "filled" && (!r || r.error))) return void appliedDone.delete(key); // the worker was restarting: the next check tries again
    if (r?.undone) dbg(`tracker: ${says}, but you undid it for ${T.label(r.entry)}: not marked again`);
    else if (r?.entry) dbg(`tracker: ${says}: ${T.label(r.entry)} marked submitted`);
    else dbg(`tracker: ${says}; ${st.status ? `this job already is ${st.status}` : "this job isn't in the tracker (never filled here): nothing added"}`);
    if (r) await afterMark(r);
  }
  function watchSubmission() {
    if (AAF.adapter.appliedShown) {
      const every = setInterval(() => (AAF.alive() ? checkApplied() : clearInterval(every)), 1500);
    }
    const trusted = (e) => AAF.trustedEvent(e);
    document.addEventListener("click", (e) => { if (trusted(e) && AAF.isSubmitControl(e.target)) arm(e.target); }, true);
    document.addEventListener("submit", (e) => { if (trusted(e)) arm(e.submitter); }, true);
    if (!inFrame)
      chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
        if (msg?.type === "SHOW_SUBMITTED" && msg.data) sendResponse(globalThis.AAF_SUBMITTED_TOAST(msg.data));
      });
    leftOver().catch(() => {}).then(() => {
      if (!get(ARMED)) return;
      check();
      poll();
    });
  }

  Object.assign(AAF, { trackFill, watchSubmission });
})();
