// Application Autofill: shared settings/profile state, learned answers, and the sensitive-field and
// application-page rules. The adapter supplies the DOM wiring (adapter.watchUserAnswers calls learn).

(() => {
  const AAF = globalThis.AAF;
  if (!AAF.once("learning")) return;
  const { norm, visible, profileValue, ATTEST, unmark } = AAF;

  // -------------------------------------------------------------- learning
  // Live state, read by every file through AAF.state (loadState replaces the values in place).
  const state = { profile: {}, settings: { useAI: true, learn: true, drafts: true, threshold: 0.75 } };
  async function loadState() {
    if (!AAF.alive()) return;
    const s = await chrome.storage.local.get(["profile", "settings"]);
    state.profile = s.profile || {};
    state.settings = { ...state.settings, ...(s.settings || {}) };
  }
  chrome.storage.onChanged.addListener(loadState);
  loadState();

  const tokens = (s) => new Set(norm(s).split(" ").filter((w) => w.length > 2));
  function findLearned(label, list) {
    const n = norm(label);
    let hit = list.find((x) => norm(x.q) === n);
    if (hit) return hit;
    const a = tokens(label);
    let best = null;
    let bestJ = 0;
    for (const x of list) {
      const b = tokens(x.q);
      let inter = 0;
      a.forEach((t) => b.has(t) && inter++);
      const j = inter / (a.size + b.size - inter || 1);
      if (j > bestJ) {
        bestJ = j;
        best = x;
      }
    }
    return bestJ >= 0.85 ? best : null;
  }

  // What may be learned lives in shared/learnrules.js (also used by the background purge and Options).
  const RULES = globalThis.AAF_LEARN_RULES;
  // Credentials and identity numbers: never learned, never sent to Claude, never filled.
  const SENSITIVE = RULES.SENSITIVE;
  const isSecretInput = (el) => el?.type === "password" || /current-password|new-password/.test(el?.getAttribute?.("autocomplete") || "");
  // The application's company names are taken out first ("2Password", "LastPass": a name, not a field).
  const isSensitive = (f) => {
    let l = ` ${f.nl} `;
    for (const c of pageCompanies()) l = l.split(` ${c} `).join(" ");
    if (isSecretInput(f.ctrl)) return true;
    if (!SENSITIVE.test(l)) return false;
    return !(RULES.essayPrompt(l.trim(), f.type) && !RULES.ASKS_SECRET.test(l));
  };
  // "When are you available...", start dates. Not "Are you available to work on-site?".
  const AVAILABILITY_Q = RULES.AVAILABILITY_Q;
  // A learned entry that must never be used (or a question that must never be learned): its category.
  const learnBlock = (q, type, a, company, ruleGaveUp) => RULES.blockedCategory(q, type, a, company, ruleGaveUp);
  // Learning only happens inside the application flow, never on sign-in / create-account pages.
  // The adapter says what "inside the application flow" looks like on its portal.
  function onApplicationPage() {
    if (document.querySelector('input[type="password"], input[autocomplete="current-password"], input[autocomplete="new-password"]')) return false;
    if (jobSearchPage()) return false;
    const heads = [...document.querySelectorAll("h1,h2,h3,[role='heading']")].filter(visible).map((h) => norm(h.innerText)).join(" | ");
    if (/sign ?in|log ?in|create (an )?account|forgot password|verify (your )?(email|account)/.test(heads)) return false;
    return AAF.adapter.isApplicationFlow();
  }
  // A job search / listing page (iCIMS /jobs/search, ?searchKeyword=, "Search Jobs" headings): its filters
  // ("Category", "Location") are never application answers.
  // An application step is never one, whatever its header says: an address with an /apply (/application) step, or a page
  // whose form asks something a search form doesn't (Workday, two live tenants: answers on .../job/<location>/<title>/apply
  // were refused as "job search page", because only the address / heading were read, and the site's own header can say
  // "Open Positions" on every page). Returns why it is a search page, or "".
  function jobSearchWhy() {
    // Headless fixtures run from file://; AAF_TEST_URL (main world only) stands in for the page's URL.
    let loc = location;
    if (globalThis.AAF_TEST_URL) try { loc = new URL(globalThis.AAF_TEST_URL); } catch {}
    const path = loc.pathname || "";
    if (/\/(apply|application)(\/|$)/i.test(path)) return "";
    // The address of a search page itself: only a resume upload or your own name / email / phone make it an application.
    if (/\/(jobs\/)?search\b|\/jobs\/intro\b|\/jobs\/?$|\/job-search\b|\/careers\/?$/i.test(path)) return hasApplicationForm(true) ? "" : `its address: ${path.slice(0, 60)}`;
    const q = (loc.search || "").match(/[?&](searchKeyword|searchCategory|searchLocation|searchRelation|keywords?|ss)=/i);
    const heads = [...document.querySelectorAll("h1, [role='heading'][aria-level='1']")].filter(visible).map((h) => norm(h.innerText)).join(" | ");
    const h = heads.match(/\b(search (for )?(jobs|openings|positions|results)|job search|find (a )?jobs?|job listings|current openings|open positions)\b/);
    if (!q && !h) return "";
    return hasApplicationForm(false) ? "" : q ? `"${q[1]}" in its address` : `its heading: "${h[0]}"`;
  }
  const jobSearchPage = () => !!jobSearchWhy();
  // Does the adapter find an application form here: a field that isn't a search filter (`strict`: a resume upload, or two
  // of your name / email / phone; a search page can have other filters and a job-alert email box).
  function hasApplicationForm(strict) {
    let fields = [];
    try { fields = AAF.adapter?.discoverFields() || []; } catch {}
    const real = fields.filter((f) => f.type === "file" || (f.nl && !RULES.GENERIC_LABEL.test(f.nl.trim()) && !/^(search|filter|keywords?)\b/.test(f.nl.trim())));
    if (!strict) return real.length > 0;
    return real.some((f) => f.type === "file") || [/\bname\b/, /\be ?mail\b/, /\bphone\b/].filter((rx) => real.some((f) => rx.test(f.nl))).length >= 2;
  }

  // The company this application is for, as normalized names: the title's "... at Acme", the host
  // (nvexa.wd5.myworkdayjobs.com, careers-hmsy.icims.com) and the board path (jobs.lever.co/palisade,
  // job-boards.greenhouse.io/stripe). A learned question that names one of them is company-specific.
  const GENERIC_HOST = /^(www|jobs?|careers?|boards?|job-boards|apply|wd\d+|myworkdayjobs|myworkday|myworkdaysite|icims|lever|greenhouse|ashbyhq|gem|eu|io|com|co|net|org)$/;
  function pageCompanies() {
    const out = new Set();
    // Headless fixtures run from file://; AAF_TEST_URL (main world only) stands in for the page's URL.
    let loc = location;
    if (globalThis.AAF_TEST_URL) try { loc = new URL(globalThis.AAF_TEST_URL); } catch {}
    const t = (document.title || "").match(/\bat ([A-Z][\w&.' -]{1,40}?)(?:\s*[-|–(:]|\s*$)/);
    if (t) out.add(t[1]);
    for (const h of (loc.hostname || "").split(".")) {
      const x = h.replace(/^careers?-|-careers?$/i, "");
      if (x.length >= 3 && !GENERIC_HOST.test(x)) out.add(x);
    }
    const segs = (loc.pathname || "").split("/").filter(Boolean);
    const seg = segs[0];
    if (seg && /(lever\.co|ashbyhq\.com|gem\.com|greenhouse\.io)$/.test(loc.hostname || "") && !/^(embed|jobs?|job_app|apply)$/.test(seg)) out.add(seg);
    // The embedded Greenhouse form names its board in the query (/embed/job_app?for=<board>).
    if (/greenhouse\.io$/.test(loc.hostname || "")) { const b = new URLSearchParams(loc.search || "").get("for"); if (b && b.length >= 3) out.add(b); }
    // Workday sites whose tenant is in the path, not the host (wd1.myworkdaysite.com/recruiting/<tenant>/..., www.myworkday.com/<tenant>/...):
    // a relationships question there had no company to be kept for, and Haiku's verdict decided it.
    if (/(^|\.)myworkday(site)?\.com$/.test(loc.hostname || "")) {
      const t = segs[0] === "recruiting" ? segs[1] : segs[0];
      if (t && !/^(wday|recruiting|en-us|[a-z]{2}-[a-z]{2})$/i.test(t)) out.add(t);
    }
    return [...new Set([...out].map((x) => RULES.singleName(norm(x))))].filter((x) => x.length >= 3);
  }
  // The page's own company when the question names it among others, in any of its forms ("the current Halvard or Wrenford
  // employee" on Wrenford Capital's form: the page's "wrenford capital", not the first name found, "halvard"). Names are
  // compared as companies (AAF.sameCompany: suffixes, aliases, a shorter form of the name).
  function pageCompanyNamed(label) {
    const named = RULES.companiesIn(label);
    if (!named.length) return "";
    const flat = (x) => x.replace(/\s+/g, "");
    for (const pc of pageCompanies()) if (named.some((n) => n === pc || flat(n) === flat(pc) || !!AAF.sameCompany?.(pc, n))) return pc;
    return "";
  }
  // The company a question names (one of this application's companies, as a whole phrase), or "".
  function companyIn(label) {
    // A possessive is the name ("Fennick’s position in AI": norm drops the apostrophe, "fennicks", and missed it).
    const l = ` ${norm(String(label || "").replace(/(\w)['’]s\b/g, "$1"))} `;
    return pageCompanies().find((c) => l.includes(` ${c} `)) || "";
  }
  // Relationship questions ("any personal or familial relationships with current Sherwood employees?", "Do you know
  // anyone who works at SageWell?"): always stored for one company, Yes or No (learned-answers review; they used to be
  // stored once as a general No with the name taken out and reused everywhere).
  const isRelationship = (q) => RULES.RELATIONSHIP_Q.test(norm(q));
  // The label with company names replaced by "[company]": this application's names, then capitalized
  // words that don't start a sentence ("Sherwood Markets, Inc." -> "[company]").
  // The company names to take out: this application's (title, site, board path) plus their known aliases, and
  // any given (an older entry's own company).
  const companyNames = (extra = []) => {
    const base = [...pageCompanies(), ...extra].filter(Boolean);
    return [...base, ...base.flatMap((c) => AAF.companyAliases?.(c) || [])];
  };
  function genericLabel(label, extra = []) {
    return RULES.companyOut(label, companyNames(extra));
  }
  // Product usage ("Have you used Sherwood?", "Are you a Sherwood customer?"): company-specific.
  function isProductUsage(f) {
    const n = f.nl;
    if (!RULES.PRODUCT_Q.test(n)) return false;
    if (/^(are|were) you\b/.test(n) && /\b(customer|user)s?\b/.test(n)) return true;
    return !!companyIn(f.label) || /\bour (app|apps|product|products|platform|service|services|tools?)\b/.test(n);
  }
  // "Have you previously applied to X?": your answer, for that company only.
  const isApplied = (label) => RULES.APPLIED_BEFORE.test(norm(label)) && !/^if\b/.test(norm(label));
  // Questions that never go to Claude or drafts (yellow until you answer; some are learnable).
  function noClaudeWhy(f) {
    if (RULES.eeoAsks(f.nl, f.type)) return "EEO / demographic";
    // The AI-use / verification question itself ("If LLM assistance ... was used, ..."): yours.
    if (RULES.AI_POLICY.test(`${f.nl} ${f.desc || ""}`)) return "AI-use policy";
    // A bare filter label ("Category", "Location") on a job search page isn't a question for Claude.
    if (RULES.GENERIC_LABEL.test(f.nl.trim())) return "search filter";
    if (/\b(e ?signature|electronic signature|signature)\b/.test(f.nl) && !/\bdate\b/.test(f.nl)) return "e-signature";
    if (isRelationship(f.label)) return "relationships";
    if (isProductUsage(f)) return "product usage";
    if (isApplied(f.label)) return "previous application (applying is not employment)";
    // School / Degree / Major / Field of study / GPA / Graduation date: the education step fills them; one that reaches
    // here (no education step on this portal, or it couldn't decide) is yours, never the classifier or Claude (Steadfast:
    // Degree and Major were classified "education status" and left yellow by the graduation rule).
    if (RULES.eduFixedLabel(f.label)) return "education field (the education step fills it; never the classifier or Claude)";
    if (RULES.countQualifier(f.label)) return "employer count with a qualifier (not computed; your answer for this wording)";
    // Experience level ("experience with generative AI / AWS", "How familiar are you with React?"): a
    // self-assessment (Empirica: Claude answered them). Choice fields and short text; an open textarea can
    // still be drafted. Your own learned answer is reused (checked before this).
    // A plain yes / no experience question is checked against your materials instead (main.js `experienceRound`).
    if (["radio", "dropdown", "checkgroup"].includes(f.type) && RULES.experienceYesNo(f.nl)) return "";
    if (["radio", "dropdown", "checkgroup", "text"].includes(f.type) && RULES.EXPERIENCE_Q.test(f.nl)) return "experience level (a self-assessment)";
    // "Which best describes your hands-on experience building ...?": the same, a multiple-choice self-assessment.
    if (RULES.selfAssess(f.label, f.type)) return "experience level (a self-assessment)";
    return "";
  }
  // Is a company-scoped entry's company this application's (learned-answers review: every question naming a company is
  // scoped to it)? The page's names (title, host, board path), compared as names (spacing, aliases), or the page's own text
  // naming it (a Workday host like "ghr.wd1" doesn't say "Bank of Fictionland"; the page does).
  function companyHere(c) {
    const n = norm(c);
    if (!n) return true;
    const flat = (x) => x.replace(/\s+/g, "");
    if (pageCompanies().some((pc) => pc === n || flat(pc) === flat(n) || !!AAF.sameCompany?.(pc, n))) return true;
    return ` ${norm(document.title)} `.includes(` ${n} `);
  }
  // May this learned entry be reused on this page? Not blocked (by a rule, or a blocking category you picked in Options),
  // approved (or review is off), not missing its company name, and general or for this company.
  function usable(x) {
    if (learnBlock(x.q, x.type, x.a, scopeOf(x), x.ruleGaveUp)) return false;
    if (RULES.entryCategory(x).blocked) return false;
    if (RULES.garbledCompany(x)) return false; // "garbled, re-check" in Options
    if (x.pending && !state.settings.learnNoReview) return false;
    // An older general relationships entry whose company name was taken out and not kept: nothing to scope it to.
    if (!x.company && /\[company\]/.test(x.q || "")) return false;
    const company = scopeOf(x);
    // Scoped to a role title ("senior commercial official": a 1.2.1 entry from before the role-title fix): no company to
    // match, and the same role named at another company's form must not take it.
    if (company && RULES.roleTitle(company)) return false;
    if (!company && isApplied(x.q || "")) return false; // a previous application is always for one company
    // "our business groups" saved before 1.2.2 as a general answer: the company it was answered for is unknown.
    if (!company && RULES.employerSelfRef(x.q || "")) return false;
    if (company && !companyHere(company) && !` ${norm(document.body?.innerText || "")} `.includes(` ${norm(company)} `)) return false;
    return true;
  }
  // The company an entry is for: its own, or (an older unscoped entry, before the background backfill has run) the one
  // its question names.
  // A mangled stored scope ("bank of", "official") is read as repaired at once (the purge stores it on the next start).
  const scopeOf = (x) => { const f = RULES.scopeFix(x); return f ? f.to : x.company || RULES.backfillScope(x)?.company || ""; };
  // findLearned, scoped: an entry for a company is used only when this page is that company's application or the
  // question itself names it (no more general relationship answers reused at other companies).
  function findLearnedFor(f, list) {
    const named = RULES.companiesIn(f.label);
    const ok = (x) => { const c = scopeOf(x); return !c || companyHere(c) || named.includes(norm(c)); };
    // An employer count is reused only for the same qualifier ("since graduating" never takes the answer to "since you
    // graduated your first undergraduate degree"; the plain count is computed, never learned).
    const qual = RULES.COUNT_EMPLOYERS.test(norm(f.label)) ? RULES.countQualifier(f.label) : null;
    const sameQual = (x) => qual === null || (!!qual && RULES.COUNT_EMPLOYERS.test(norm(x.q || "")) && RULES.countQualifier(x.q) === qual);
    // A self-assessment ("Which best describes your hands-on experience ...?") is reused only for the same question
    // (exact, normalized): different wording is a different question, never a near match. main.js then needs an option
    // reading exactly your saved answer (exactLearnedOption).
    if (RULES.selfAssess(f.label, f.type)) return (list || []).find((x) => ok(x) && norm(x.q) === norm(f.label)) || null;
    // An answer kept because a rule gave up: the same question only ("years ... with Python" is not "... with Java").
    return findLearned(f.label, (list || []).filter((x) => ok(x) && sameQual(x) && (!x.ruleGaveUp || norm(x.q) === norm(f.label))));
  }
  // A learned self-assessment answer is used only when this field lists an option reading exactly the saved answer
  // (normalized: case, punctuation, curly quotes); never the closest different option. Returns that option's text, or
  // null (logged with the options), so the question goes on to the normal pipeline.
  async function exactLearnedOption(f, hit) {
    const opts = ((await AAF.adapter?.readOptions?.(f)) || []).map(String);
    const want = String(hit.a || "").split(" | ").map((t) => t.trim()).filter(Boolean);
    const found = want.map((w) => opts.find((o) => norm(o) === norm(w)));
    if (found.length && found.every(Boolean)) return f.type === "checkgroup" ? { checkAll: found, what: "learned answer (exact option)" } : found[0];
    AAF.dbg(`learned answer not used: no option reads exactly "${String(hit.a).slice(0, 80)}" (a self-assessment is reused only with the same option; options [${opts.map((o) => `"${o.slice(0, 60)}"`).join(", ")}]): ${f.label.slice(0, 80)}`);
    return null;
  }

  // The checks before an answer is saved (sensitive, the page, filters, rules, blocked categories), synchronous so the
  // submit sweep can run them while the page is leaving. Returns { q, company } to save, or { skip, why } (why = the log
  // reason; "" = nothing to say). `sweep`: called from learnSweep (free text is allowed there, for this company only).
  function learnCheck(f, value, { sweep = false } = {}) {
    const lab = f.label.slice(0, 80);
    if (isSecretInput(f.ctrl) || isSensitive(f)) return { skip: true, why: "sensitive" };
    const search = jobSearchWhy();
    if (!onApplicationPage()) return { skip: true, why: search ? `job search page: ${search}` : "not an application page (a sign-in / password page, or the adapter says it isn't the application)", page: true };
    // A bare filter label ("Category", "Location", "Department", "Keyword"): never an application answer.
    if (RULES.GENERIC_LABEL.test(f.nl.trim())) return { skip: true, why: "search filter" };
    // Open-ended free text (a textarea, or an answer over 150 characters): a draft for each job. Learned only from the
    // submit sweep, and only for this application's company (your rewritten draft is reused on that company's
    // applications, never another's).
    // A choice (radio / checkbox group / dropdown / checkbox) is never free text, however long its options: a checkbox
    // group's "A | B | C | D" went over 150 characters and its final set was refused as free text.
    const free = !RULES.CHOICE_TYPES.includes(f.type) && (f.type === "textarea" || String(value).trim().length > 150);
    let freeCompany = "";
    if (free) {
      if (!sweep) return { skip: true, why: AAF.adapter?.learnOnSubmit ? "free-text answer, saved for this company when you submit" : "free-text answer", free: true };
      freeCompany = pageCompanies()[0] || "";
      if (!freeCompany) return { skip: true, why: "free-text answer, no company on this page to keep it for" };
    }
    // A label that only says to pick ("Please select one of the below options"): the chosen option's own text
    // is the question when it's a full statement; otherwise there's nothing to learn.
    let qText = f.label;
    if (RULES.GENERIC_PROMPT.test(f.nl.trim())) {
      if (String(value).trim().length >= 25) qText = String(value).trim();
      else return { skip: true, why: "generic label" };
    }
    // How / where did you hear: only Options answers it (said even though a rule fills it). Not logged while a
    // fill runs: Chrome marks the change event from our own label click as trusted.
    // The rule's answer matched no option on this fill (main.js): it didn't answer.
    const failed = !!AAF.run?.ruleFailed?.has(`${f.type}|${f.nl}`);
    if (learnBlock(qText, f.type, value, freeCompany) === "source" && !failed) return { skip: true, why: "source" };
    const pv = profileValue(f, state.profile);
    // A rule answers it (profile, fixed answer, office rule, ...): nothing to learn. Attestations may only
    // ever be filled from an exact learned answer, so those are learned.
    if (AAF.adapter.isSectionField(f)) return { skip: true, why: "a section field (work / education / languages), filled from your profile" };
    // A category a rule owns (RULE_OWNED: previous employment, years of experience ...) blocks only while the rule
    // answers; left for you, or its answer matched no option, your answer is saved. The other categories always block.
    const first = learnBlock(qText, f.type, value, freeCompany);
    const owned = RULES.RULE_OWNED.has(first) ? first : "";
    if (pv !== undefined && pv !== ATTEST && pv !== AAF.NEEDS && !(owned && failed)) return { skip: true, why: "a rule answers it" };
    const cat = owned ? learnBlock(qText, f.type, value, freeCompany, true) : first;
    if (cat) return { skip: true, why: cat, q: qText };
    // A rule that leaves the question for you (relationships, a referral of an official, ...) blocks Claude, not your
    // own answer: it's learned, and reused (blue) the next time that rule gives up. The ones that stay yours every time
    // (EEO, pay, start dates, AI usage, e-signatures, legal agreements ...) are blocked categories, refused just above.
    // Every question that names a company is stored for that company only (learned-answers review): this application's
    // company when the question names it, else the company it names (shared/learnrules.js `companiesIn`); relationship
    // and product-usage questions always (this application's company when none is named), Yes or No alike.
    let company = freeCompany || companyIn(qText) || pageCompanyNamed(qText) || RULES.companiesIn(qText)[0] || "";
    if ((isRelationship(qText) || isProductUsage(f) || isApplied(qText)) && !company) company = pageCompanies()[0] || "";
    // Previous employment, and "relevant" experience, are about this employer / job: never a general answer.
    if (!company && (/^previous employment/.test(owned) || (owned === "years of experience" && /\b(relevant|related|similar)\b/.test(norm(qText))))) {
      company = pageCompanies()[0] || "";
      if (!company) return { skip: true, why: `${owned}, no company on this page to keep it for`, q: qText };
    }
    // A relationships question is kept for one company only, never as a general answer.
    if (isRelationship(qText) && !company) return { skip: true, why: "relationships question, no company on this page to keep it for", q: qText };
    // "our business groups", "our offices", "Which of our teams ...": the employer without its name. Kept for this page's
    // company only (Workday's "Opportunities are available in our below business groups" would otherwise be general).
    let ours = false;
    if (!company && RULES.employerSelfRef(qText)) {
      company = pageCompanies()[0] || "";
      if (!company) return { skip: true, why: 'the question says "our" / "we" (this employer) without naming it, and no company on this page to keep it for', q: qText };
      ours = true;
    }
    return { q: qText, company, lab, ours, owned };
  }

  // Answers sent at answer time this page (label -> value): the submit sweep doesn't send them again.
  const learnedNow = new Map();

  // Every learned answer is saved by the background (background.js saveLearned, message LEARN_SAVE): one save path for
  // answer time and submit, classified there (the learning classifier, cached), merged into `learned` in one queue, and
  // logged in the service worker ("learn saved: ..."). Before 1.2.1 learn() wrote storage itself and classified through
  // CLASSIFY_LEARN, while the submit sweep used LEARN_SAVE; the background's drops were logged only when the page was
  // still there to hear the reply, so a refused answer left no trace at all.
  let classifierSaid = "";
  function sendLearn(entries, via) {
    for (const x of entries) AAF.dbg(`learn: ${String(x.q).slice(0, 80)} -> ${JSON.stringify(x.a.length > 80 ? x.a.slice(0, 77) + "..." : x.a)} sent to background (${via}${x.company ? `, only for ${x.company}` : ", general"}; the classifier checks it before it's saved)`);
    let p;
    try {
      p = chrome.runtime.sendMessage({ type: "LEARN_SAVE", entries, via });
    } catch (e) {
      AAF.dbg(`learn: save failed: ${e.message || e}`);
      return Promise.resolve(null);
    }
    return Promise.resolve(p).then((res) => {
      if (res?.error) AAF.dbg(`learn: save failed: ${res.error}`);
      if (res?.classifier && classifierSaid !== res.classifier) {
        classifierSaid = res.classifier;
        AAF.dbg(`learn: the question classifier is unavailable (${res.classifier}); the patterns alone decided`);
      }
      for (const q of res?.saved || []) AAF.dbg(`learn: saved by the background: ${String(q).slice(0, 80)}`);
      for (const d of res?.dropped || []) AAF.dbg(`learn: skipped (${d.kind}${d.classified ? ", classified" : ""}): ${String(d.q).slice(0, 80)}`);
      return res;
    }, (e) => {
      AAF.dbg(`learn: save failed: ${e?.message || e}`);
      return null;
    });
  }

  async function learn(f, value) {
    // Orphaned after an extension reload: chrome.storage would throw "Extension context invalidated".
    if (!AAF.alive()) return;
    if (!value) return;
    // Never while a fill runs (Chrome marks the change event from our own label click as trusted), nor just
    // after a stopped one (its last clicks' events can arrive late). Not logged: these are our own clicks.
    if (AAF.filling || Date.now() < (AAF.noLearnUntil || 0)) return;
    const lab = f.label.slice(0, 80);
    if (!state.settings.learn) return AAF.dbg(`learn: skipped (learning is off in the popup): ${lab}`);
    // No question label (the fill's resolver found none): say which field, with its markup, so the page's structure
    // shows in the log (Fennick's Ashby rating logged "label too short to be a question: " and nothing else).
    if (!f.nl) return AAF.dbg(`learn: skipped (no question label found for this ${f.type}${f.id ? ` #${f.id}` : ""}): ${AAF.fieldHtml?.(f) || ""}`);
    if (f.nl.length < 8) return AAF.dbg(`learn: skipped (label too short to be a question): "${lab}"`);
    // Never learned: sensitive fields, dates (a change event only sees one box, "2027"), compensation,
    // notice periods, file uploads (never a file path), location / attendance, availability, fixed answers
    // (shared/learnrules.js). Availability answers go stale ("When are you available?" was once learned as
    // 10/21/2026).
    // Already sent with this value by the submit sweep (a quick submit right after your answer): not sent twice.
    if (swept.get(f.label) === value) return;
    const chk = learnCheck(f, value);
    if (chk.skip) {
      AAF.dbg(`learn: skipped (${chk.why || "nothing to learn"}): ${(chk.q && !/^(sensitive|job search page|search filter|free-text|generic label|source)/.test(chk.why) ? chk.q : f.label).slice(0, 80)}`);
      return;
    }
    if (f.c.dataset.wdaf) unmark(f.c);
    learnedNow.set(f.label, value);
    if (chk.ours) AAF.dbg(`learn: the question says "our" / "we" without naming the employer: kept for ${chk.company} only (this page's company), reused only on its applications: ${lab}`);
    if (chk.owned) AAF.dbg(`learn: ${chk.owned}: the rule gave no answer here, so yours is kept: ${lab}`);
    await sendLearn([{ q: chk.q, a: value, type: f.type, ...(chk.company ? { company: chk.company } : {}), ...(chk.owned ? { ruleGaveUp: true } : {}) }], "answer time");
  }

  // ------------------------------------------------------------- learning at submit (every portal but Workday / YC)
  // When you submit the application (your click on its submit / apply button, or the form's submit event) and, as a
  // fallback, when the page goes away (pagehide: an SPA submit or a custom button the listener missed), every field you
  // answered or changed yourself (main.js's hand-edit tracker, `AAF.editedByUser`: never a value this extension wrote
  // that you left alone) is read synchronously, run through the same checks as learn(), and handed to the background
  // (LEARN_SAVE), which classifies and saves it even if the page has already gone. Nothing is ever prevented, delayed or
  // clicked: the listeners only read. Free text (a draft you rewrote, your own textarea answer) is saved for this
  // company only. Answers learn() already saved with the same value aren't sent again.
  const swept = new Map(); // label -> value sent this page
  const SWEEP_TYPES = new Set(["text", "textarea", "dropdown", "radio", "checkgroup"]);
  function learnSweep(via) {
    const A = AAF.adapter;
    if (!A?.learnOnSubmit || !AAF.alive() || !state.settings.learn) return;
    if (AAF.filling || Date.now() < (AAF.noLearnUntil || 0)) return;
    let fields;
    try {
      fields = A.discoverFields();
    } catch {
      return;
    }
    const mine = fields.filter((f) => f.label && SWEEP_TYPES.has(f.type) && AAF.editedByUser?.(f));
    if (!mine.length) return;
    if (!onApplicationPage()) {
      AAF.dbg(`learn: skipped at ${via} (not an application page): ${mine.length} answers`);
      return;
    }
    const entries = [];
    for (const f of mine) {
      const value = String((A.learnValue || A.currentValue)?.(f) || "").trim();
      if (!value) continue;
      if (swept.get(f.label) === value || learnedNow.get(f.label) === value) continue;
      swept.set(f.label, value);
      // The checks first, so a short label still says why ("Gender": EEO), then the length learn() also asks for.
      let chk = learnCheck(f, value, { sweep: true });
      if (!chk.skip && f.nl.length < 8) chk = { skip: true, why: "label too short to be a question" };
      if (chk.skip) {
        AAF.dbg(`learn: skipped at ${via} (${chk.why || "nothing to learn"}): ${f.label.slice(0, 80)}`);
        continue;
      }
      entries.push({ q: chk.q, a: value, type: f.type, ...(chk.company ? { company: chk.company } : {}), ...(chk.owned ? { ruleGaveUp: true } : {}) });
    }
    if (!entries.length) return;
    sendLearn(entries, `${A.name}, at ${via}`);
  }
  // A click on the page's own submit / apply button (yours: trusted), or the form's submit event. Capture phase,
  // read-only.
  const SUBMIT_TEXT = /^(submit|apply|apply now|submit application|submit your application|send application|submit profile|finish|complete application)$/i;
  function isSubmitControl(el) {
    const b = el?.closest?.('button, input[type="submit"], [role="button"]');
    if (!b || AAF.isOwnUI?.(b)) return false;
    if (b.matches('button[type="submit"], input[type="submit"]')) return true;
    return SUBMIT_TEXT.test(norm(b.innerText || b.value || ""));
  }
  // Fixtures dispatch untrusted events; only a test page (main world) can set this flag.
  const trusted = (e) => e.isTrusted || !!globalThis.AAF_TEST_TRUSTED_EVENTS;
  AAF.trustedEvent = trusted;
  function watchSubmit() {
    document.addEventListener("click", (e) => { if (trusted(e) && isSubmitControl(e.target)) learnSweep("submit"); }, true);
    document.addEventListener("submit", (e) => { if (trusted(e)) learnSweep("submit"); }, true);
    window.addEventListener("pagehide", () => learnSweep("pagehide"), true);
  }

  // A learned answer as a value to fill: a checkbox group's set (" | "-separated ticked options) checks each of them.
  function learnedFill(f, hit) {
    if ((f.type === "checkgroup" && hit.type === "checkgroup") || (f.type === "multi" && hit.type === "multi")) return { checkAll: String(hit.a).split("|").map((t) => t.trim()).filter(Boolean), what: "learned answer" };
    return hit.a;
  }

  Object.assign(AAF, { exactLearnedOption, learnedFill, sendLearn, learnSweep, watchSubmit, isSubmitControl, learnCheck, state, loadState, findLearned, learnedScope: scopeOf, learnBlock, pageCompanies, companyIn, usableLearned: usable, jobSearchPage, hasApplicationForm, findLearnedFor, genericLabel, isProductUsage, noClaudeWhy, isRelationshipQ: isRelationship, SENSITIVE, AVAILABILITY_Q, isSecretInput, isSensitive, onApplicationPage, learn });
})();
