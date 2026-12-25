// Request-body check for background.js (run by tests/run.ps1, or: node tests/bg-request.js).
// Loads background.js with a stubbed `chrome` and `fetch`, calls every Claude path (answers, drafts, YC note, meaning
// mapper, experience check, question classifier, preference mapper, learning classifier) and fails (exit 1) when a
// request body carries a sampling parameter (temperature / top_p / top_k), which current models reject. Also checks
// that an HTTP 400 is reported as a rejected request, naming the parameter.
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const store = {
  profile: { firstName: "Test", lastName: "Applicant", email: "test@example.com", api: { key: "test-key", model: "claude-haiku-5-5" }, experiences: [], education: [] },
  settings: { useAI: true, learn: true },
  learned: [],
};
const bodies = [];
let reply = { status: 200, json: { content: [{ type: "text", text: "[]" }], stop_reason: "end_turn" } };
// Replies to send in order before falling back to `reply` (the cut-off retry check).
const replies = [];

// Any chrome API not stubbed below: a callable proxy whose calls resolve to undefined.
const any = () => new Proxy(function () {}, { get: (t, k) => (k === "then" ? undefined : any()), apply: () => Promise.resolve(undefined) });
const chrome = new Proxy({
  storage: { local: {
    get: async (keys) => {
      const ks = typeof keys === "string" ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys || {});
      const out = typeof keys === "object" && !Array.isArray(keys) && keys ? { ...keys } : {};
      for (const k of ks) if (store[k] !== undefined) out[k] = JSON.parse(JSON.stringify(store[k]));
      return out;
    },
    set: async (o) => Object.assign(store, o),
  }, onChanged: any() },
}, { get: (t, k) => (k in t ? t[k] : any()) });

// The extension's own files as background.js buildInfo() reads them (chrome.runtime.getURL + fetch): a clone on main.
const manifest = { version: "9.9.9" };
let ownFiles = { ".git/HEAD": "ref: refs/heads/main\n", ".git/refs/heads/main": "0123456789abcdef0123456789abcdef01234567\n" };
chrome.runtime = new Proxy({ getManifest: () => manifest, getURL: (p) => "chrome-extension://test/" + p }, { get: (t, k) => (k in t ? t[k] : any()) });
const ctx = {
  chrome, console: { log() {}, warn() {}, error() {} }, setTimeout, clearTimeout, AbortController, URL, TextEncoder,
  fetch: async (url, init) => {
    if (typeof url === "string" && url.startsWith("chrome-extension://")) {
      const body = ownFiles[url.replace("chrome-extension://test/", "")];
      return { ok: body !== undefined, status: body !== undefined ? 200 : 404, text: async () => body || "" };
    }
    bodies.push(JSON.parse(init.body));
    const r = replies.length ? replies.shift() : reply;
    return { ok: r.status < 300, status: r.status, json: async () => r.json };
  },
};
ctx.globalThis = ctx;
ctx.self = ctx;
ctx.importScripts = (...files) => { for (const f of files) vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), ctx, { filename: f }); };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, "background.js"), "utf8"), ctx, { filename: "background.js" });

const calls = {
  "answers (askAI)": () => ctx.askAI({ questions: [{ id: 1, question: "Why this role?" }], context: {} }),
  "drafts (draftAI)": () => ctx.draftAI({ questions: [{ id: 1, question: "Why Acme?" }], job: {}, context: {} }),
  "YC note (ycNoteAI)": () => ctx.ycNoteAI({ founder: "Alex", company: "Acme", job: {} }),
  "meaning mapper (mapMeaningAI)": () => ctx.mapMeaningAI({ question: "Are you 18?", meaning: "yes", options: ["I am 18 or older", "I am not"] }),
  "experience check (experienceCheck)": () => ctx.experienceCheck({ questions: [{ id: 1, question: "Do you have experience with Python?" }] }),
  "question classifier (classifyAsk)": () => ctx.classifyAsk({ questions: [{ id: 1, question: "What is your favorite color?", type: "text" }], site: "test" }),
  "preference mapper (mapPrefs)": () => ctx.mapPrefs({ question: "Which teams?", options: ["Search & Ranking"], prefs: ["Infrastructure"] }),
  "learning classifier (classifyQuestions)": () => ctx.classifyQuestions(["What is your favorite color?"]),
  "setup prefill (prefillAI)": () => ctx.prefillAI({ resumeText: "Test Applicant\nSoftware Engineer Intern, Contoso", linkedinText: "" }),
};

const BANNED = ["temperature", "top_p", "top_k"];
(async () => {
  let failed = 0;
  for (const [name, fn] of Object.entries(calls)) {
    const before = bodies.length;
    try { await fn(); } catch (e) { console.log(`FAIL ${name}: threw ${e.message}`); failed++; continue; }
    const sent = bodies.slice(before);
    if (!sent.length) { console.log(`FAIL ${name}: no request was sent`); failed++; continue; }
    const bad = sent.flatMap((b) => BANNED.filter((k) => k in b));
    if (bad.length) { console.log(`FAIL ${name}: request body has ${[...new Set(bad)].join(", ")}`); failed++; }
    else console.log(`ok   ${name}: ${sent.length} request(s), keys ${[...new Set(sent.flatMap(Object.keys))].join(", ")}`);
  }
  // A rejected request (HTTP 400 naming a parameter) is an error that says so, not "unavailable".
  reply = { status: 400, json: { type: "error", error: { type: "invalid_request_error", message: "`temperature` is deprecated for this model." } } };
  const cachesBefore = JSON.stringify([store.askClassCache, store.learnClassCache]);
  const res = await ctx.classifyAsk({ questions: [{ id: 1, question: "Another question?", type: "text" }], site: "test-400" });
  if (/rejected the request \(HTTP 400, a request parameter\): `temperature` is deprecated/.test(res?.error || "")) console.log(`ok   HTTP 400: "${res.error}"`);
  else { console.log(`FAIL HTTP 400: got ${JSON.stringify(res)}`); failed++; }
  // A failed classifier call (either classifier) writes nothing to its cache.
  const lres = await ctx.classifyQuestions(["Another question?"]);
  const cachesAfter = JSON.stringify([store.askClassCache, store.learnClassCache]);
  if (lres?.error && cachesAfter === cachesBefore) console.log("ok   failed classifier calls: both caches unchanged");
  else { console.log(`FAIL failed classifier calls changed a cache: ${cachesBefore} -> ${cachesAfter}`); failed++; }
  // On start, entries that aren't a category are dropped; real ones stay.
  store.askClassCache = { "a|text|good": { c: "other", at: 1 }, "a|text|bad": { c: "unavailable", at: 1 }, "a|text|empty": {}, "steadfast.icims.com|dropdown|degree": { c: "education status", at: 1 }, "steadfast.icims.com|text|major": { c: "education status", at: 1 }, "jobs.ashbyhq.com|radio|what year are you currently in": { c: "education status", at: 1 } };
  store.learnClassCache = { good: "general", bad: "", worse: "unavailable" };
  const dropped = await ctx.cleanClassCaches();
  const ok = dropped === 7 && JSON.stringify(Object.keys(store.askClassCache)) === '["a|text|good"]' && JSON.stringify(store.learnClassCache) === '{"good":"general"}';
  if (ok) console.log("ok   start-up cleanup: dropped 7 entries (not a category, or a fixed education label: Degree / Major / class year), kept the real ones");
  else { console.log(`FAIL start-up cleanup: dropped ${dropped}, left ${JSON.stringify([store.askClassCache, store.learnClassCache])}`); failed++; }
  // On start the purge repairs scopes the old extraction mangled, and records the old one (Options shows it).
  reply = { status: 200, json: { content: [{ type: "text", text: "[]" }], stop_reason: "end_turn" } };
  store.learned = [
    { q: "Do you have any relatives employed by Bank of Fictionland?", a: "No", type: "radio", company: "bank of" },
    { q: "Do you have any relatives employed by B&Q Global?", a: "No", type: "radio", company: "b q global" },
    { q: "Are you an immediate family member of a non-US Government Official?", a: "No", type: "radio", company: "official" },
  ];
  await ctx.purgeLearned();
  const got = store.learned.map((x) => `${x.company || "(general)"}${x.scopeFixed ? ` (was ${x.scopeFixed.from})` : ""}`).join(", ");
  if (got === "bank of fictionland (was bank of), b q global, (general) (was official)") console.log(`ok   scope repair on start: ${got}`);
  else { console.log(`FAIL scope repair on start: ${got}`); failed++; }
  // A doubled scope ("only for brackwater brackwater": the old extraction ran over a sentence end, "... at Brackwater.
  // Brackwater employees ...") is repaired to the single name and merged with the entry already kept for it (the approved
  // one wins over a pending one); a new save with a doubled company is stored under the single name.
  store.learned = [
    { q: "Do you have any relatives employed by Brackwater?", a: "Yes", type: "radio", company: "brackwater brackwater", pending: true, updated: 5, classified: "general" },
    { q: "Do you have any relatives employed by Brackwater?", a: "No", type: "radio", company: "brackwater", updated: 1, classified: "general" },
    { q: "Do you know anyone who works at Brackwater?", a: "No", type: "radio", company: "brackwater brackwater", updated: 2, classified: "general" },
  ];
  store.learnedDeleted = [];
  await ctx.purgeLearned();
  await ctx.saveLearned([{ q: "Have you interviewed with Brackwater before?", a: "No", type: "radio", company: "brackwater brackwater" }]);
  {
    const got = store.learned.map((x) => `${x.company}=${x.a}${x.pending ? " (pending)" : ""}`).join(", ");
    if (got === "brackwater=No, brackwater=No, brackwater=No (pending)" && store.learned.length === 3) console.log(`ok   doubled scope repaired and merged: ${got}`);
    else { console.log(`FAIL doubled scope: ${got}`); failed++; }
  }
  // A profile field learned as an answer (Steadfast: "Email (Please do not use an .edu email address)" = your email,
  // pending) is moved to Recently deleted on start.
  store.learned = [{ q: "Email (Please do not use an .edu email address)", a: "test@example.com", type: "text", company: "steadfast", pending: true }];
  store.learnedDeleted = [];
  await ctx.purgeLearned();
  const del = (store.learnedDeleted || []).find((x) => /\.edu email/.test(x.q));
  if (!store.learned.length && del && /profile field/.test(del.reason)) console.log(`ok   profile-field entry removed on start: "${del.reason}"`);
  else { console.log(`FAIL profile-field entry: learned ${JSON.stringify(store.learned)}, deleted ${JSON.stringify(store.learnedDeleted)}`); failed++; }
  // An AI / tool usage disclosure learned as an answer (Stackline AV: "Application Verification: If LLM assistance ...",
  // pending, shown as "Automatic (other)") is moved to Recently deleted on start.
  store.learned = [{ q: "Application Verification: If LLM assistance or automated tool generation was used in completing this application, please indicate so here.", a: "No", type: "dropdown", pending: true }];
  store.learnedDeleted = [];
  await ctx.purgeLearned();
  const aiDel = (store.learnedDeleted || []).find((x) => /LLM assistance/.test(x.q));
  if (!store.learned.length && aiDel && /AI \/ tool usage disclosure/.test(aiDel.reason)) console.log(`ok   AI-usage disclosure entry removed on start: "${aiDel.reason}"`);
  else { console.log(`FAIL AI-usage disclosure entry: learned ${JSON.stringify(store.learned)}, deleted ${JSON.stringify(store.learnedDeleted)}`); failed++; }
  // Learning at submit (shared/learning.js learnSweep -> LEARN_SAVE -> saveLearned): the same answer to an approved entry
  // stays approved; free text is saved only with a company (pending review); free text without one is dropped; a
  // question the classifier puts in a never-learn category is dropped.
  {
    store.learned = [{ q: "Do you hold a CFA charter?", a: "No", type: "radio", updated: 1 }];
    store.learnedDeleted = [];
    const saved = reply;
    reply = { status: 200, json: { content: [{ type: "text", text: "[{\"id\": 2, \"category\": \"sensitive\"}]" }], stop_reason: "end_turn" } };
    const r = await ctx.saveLearned([
      { q: "Do you hold a CFA charter?", a: "No", type: "radio" },
      { q: "Why do you want to work here?", a: "I want to build trading tools with a small team.", type: "textarea", company: "brambleton" },
      { q: "What is your favourite snack?", a: "Apples", type: "text" },
      { q: "Why do you want to work here?", a: "No company to keep it for.", type: "textarea" },
    ]);
    reply = saved;
    const cfa = store.learned.find((x) => /CFA/.test(x.q));
    const why = store.learned.find((x) => /work here/.test(x.q));
    const ok = cfa && !cfa.pending && why?.company === "brambleton" && why.pending && !store.learned.some((x) => /snack/.test(x.q)) &&
      store.learned.length === 2 && r.dropped.some((d) => /snack/.test(d.q) && d.kind === "sensitive") && r.dropped.some((d) => d.kind === "free-text answer");
    if (ok) console.log(`ok   learning at submit: approved answer kept approved, free text saved only for brambleton (pending), dropped: ${r.dropped.map((d) => d.kind).join(", ")}`);
    else { console.log(`FAIL learning at submit: ${JSON.stringify({ r, learned: store.learned })}`); failed++; }
    // The start-up purge keeps it (free text with a company isn't "free-text answer"); without a company it goes.
    store.learned.push({ q: "Tell us about yourself.", a: "An older free-text entry with no company.", type: "textarea", updated: 1 });
    for (const x of store.learned) x.classified = "general";
    await ctx.purgeLearned();
    const kept = store.learned.some((x) => /work here/.test(x.q) && x.company === "brambleton");
    const gone = (store.learnedDeleted || []).some((x) => /Tell us about yourself/.test(x.q) && /free-text answer/.test(x.reason));
    if (kept && gone) console.log("ok   start-up purge: free text kept for brambleton, unscoped free text moved to Recently deleted");
    else { console.log(`FAIL purge of free text: ${JSON.stringify({ learned: store.learned, deleted: store.learnedDeleted })}`); failed++; }
    store.learned = [];
    store.learnedDeleted = [];
  }
  // One save path for answer time and submit (1.2.1): saves arriving together are queued (two at once read the same
  // `learned` and the second write lost the first); a company-scoped relationships / referral question is kept when the
  // classifier calls it recruiting status (the 1.2.0 prompt listed referrals there), a general one isn't; every save and
  // drop is logged in the worker.
  {
    store.learned = [];
    store.learnedDeleted = [];
    store.learnClassCache = {};
    const saved = reply;
    reply = { status: 200, json: { content: [{ type: "text", text: "[{\"id\": 0, \"category\": \"recruiting status\"}]" }], stop_reason: "end_turn" } };
    const ref = "To the best of your knowledge, are you a referral of a current Fernmoor Bank employee?";
    const [a, b] = await Promise.all([
      ctx.queueLearnSave([{ q: ref, a: "No", type: "dropdown", company: "fernmoor bank" }], "answer time"),
      ctx.queueLearnSave([{ q: "Were you referred by an employee for this job?", a: "No", type: "dropdown" }], "answer time"),
    ]);
    reply = saved;
    const kept = store.learned.find((x) => x.q === ref);
    const ok = kept?.company === "fernmoor bank" && kept.pending && store.learned.length === 1 && a.saved.length === 1 && b.dropped[0]?.kind === "recruiting status";
    if (ok) console.log("ok   learn save queue: the company-scoped referral question saved despite the classifier; the general one dropped");
    else { console.log(`FAIL learn save queue: ${JSON.stringify({ a, b, learned: store.learned })}`); failed++; }
    // Fernmoor Bank (live, 1.2.1): Haiku called a client official's referral "previous employment"; a relationships
    // question is never vetoed by the classifier, and one with no company is not saved (never as a general answer).
    store.learned = [];
    store.learnClassCache = {};
    reply = { status: 200, json: { content: [{ type: "text", text: "[{\"id\": 0, \"category\": \"previous employment (work history rule)\"}]" }], stop_reason: "end_turn" } };
    const sco = "To the best of your knowledge, are you a referral of a current Senior Commercial Official of a client?";
    const c = await ctx.queueLearnSave([{ q: sco, a: "No", type: "dropdown", company: "fernmoor" }], "answer time");
    store.learnClassCache = {};
    const d = await ctx.queueLearnSave([{ q: sco + " (no company)", a: "No", type: "dropdown" }], "answer time");
    reply = saved;
    if (c.saved.length === 1 && store.learned.length === 1 && store.learned[0].company === "fernmoor" && /no company/.test(d.dropped[0]?.kind || "")) console.log("ok   learn save: a referral of a client's official kept despite a previous-employment verdict; without a company not saved");
    else { console.log(`FAIL learn save referral: ${JSON.stringify({ c, d, learned: store.learned })}`); failed++; }
    // A rule-owned category whose rule gave no answer (`ruleGaveUp`): kept, by the save, the classifier and the start-up
    // purge; without the mark it's still refused / removed, and pay stays refused with it.
    {
      const verdict = (c) => { store.learnClassCache = {}; reply = { status: 200, json: { content: [{ type: "text", text: JSON.stringify([{ id: 0, category: c }]) }], stop_reason: "end_turn" } }; };
      store.learned = [];
      store.learnedDeleted = [];
      const tp = "Have you worked as third party labor or an independent contractor to Fernmoor Bank?";
      verdict("previous employment (work history rule)");
      const e1 = await ctx.queueLearnSave([{ q: tp, a: "Yes", type: "dropdown", company: "fernmoor bank", ruleGaveUp: true }], "answer time");
      verdict("years of experience");
      const e2 = await ctx.queueLearnSave([{ q: "How many years of experience do you have with Python?", a: "3", type: "dropdown", ruleGaveUp: true }], "answer time");
      const e3 = await ctx.queueLearnSave([{ q: "How many years of experience do you have with Java?", a: "3", type: "dropdown" }], "answer time");
      const e4 = await ctx.queueLearnSave([{ q: "What are your salary expectations?", a: "50", type: "dropdown", ruleGaveUp: true }], "answer time");
      store.learned.push({ q: "How many years of experience do you have with Go?", a: "1", type: "dropdown", updated: 1, classified: "general" });
      for (const x of store.learned) { delete x.classified; }
      verdict("years of experience");
      await ctx.purgeLearned();
      reply = saved;
      const left = store.learned.map((x) => x.q.replace(/^.* (\S+)\?$/, "$1")).sort().join(", ");
      if (e1.saved.length === 1 && e2.saved.length === 1 && !e3.saved.length && !e4.saved.length && left === "Bank, Python" && store.learned.every((x) => x.ruleGaveUp)) console.log("ok   learn save: rule-owned categories kept when the rule gave no answer (save, classifier, purge); unmarked ones and pay still refused");
      else { console.log(`FAIL rule gave up: ${JSON.stringify({ e1, e2, e3, e4, learned: store.learned })}`); failed++; }
    }
    // A self-assessment (Ashby, live): Haiku called "Which best describes your hands-on experience ...?" a job-specific
    // requirement; it describes you, so the classifier can't veto it (saved general). The job's own conditions still can.
    store.learned = [];
    store.learnClassCache = {};
    reply = { status: 200, json: { content: [{ type: "text", text: "[{\"id\": 0, \"category\": \"job-specific requirement\"}]" }], stop_reason: "end_turn" } };
    const sa = await ctx.queueLearnSave([{ q: "Which best describes your hands-on experience building backend or full-stack software?", a: "I have built production systems.", type: "radio" }], "answer time");
    store.learnClassCache = {};
    const oc = await ctx.queueLearnSave([{ q: "Which best describes your availability for weekend shifts?", a: "Every other weekend", type: "radio" }], "answer time");
    reply = saved;
    if (sa.saved.length === 1 && !store.learned[0]?.company && oc.saved.length === 0 && /job-specific/.test(oc.dropped[0]?.kind || "")) console.log("ok   learn save: a self-assessment kept (general) despite a job-specific verdict; a shift question still dropped");
    else { console.log(`FAIL learn save self-assessment: ${JSON.stringify({ sa, oc, learned: store.learned })}`); failed++; }
    reply = { status: 200, json: { content: [{ type: "text", text: "[{\"id\": 0, \"category\": \"general\"}]" }], stop_reason: "end_turn" } };
    store.learned = [];
    await Promise.all(["one", "two", "three"].map((w) => ctx.queueLearnSave([{ q: `Which ${w} language do you use most often?`, a: "Python", type: "dropdown" }], "answer time")));
    reply = saved;
    if (store.learned.length === 3) console.log("ok   learn save queue: three saves at once, three entries");
    else { console.log(`FAIL learn save queue: ${store.learned.length} of 3 entries kept`); failed++; }
    store.learned = [];
    store.learnClassCache = {};
  }
  // The meaning mapper's budget and a reply cut off at max_tokens (Kestrel: 200 tokens cut it off, and the retry carried
  // the truncated reply): sent again as the same request (one user message, the DETAIL line kept, no truncated
  // assistant turn) with four times the room.
  {
    const before = bodies.length;
    replies.push({ status: 200, json: { content: [{ type: "text", text: "[{\"id\": " }], stop_reason: "max_tokens" } });
    replies.push({ status: 200, json: { content: [{ type: "text", text: "[{\"id\": 0}]" }], stop_reason: "end_turn" } });
    const r = await ctx.mapMeaningAI({ question: "Are you based in New York City?", meaning: "yes", detail: "the applicant lives in New York City today (not relocating)", options: ["I live in NYC today", "I'd relocate to NYC"] });
    const [b1, b2] = bodies.slice(before);
    const ok = r?.option === "I live in NYC today" && b1?.max_tokens >= 1024 && b2?.max_tokens === b1.max_tokens * 4 &&
      b2.messages.length === 1 && b2.messages[0].content === b1.messages[0].content && /DETAIL: the applicant lives in New York City/.test(b1.messages[0].content);
    if (ok) console.log(`ok   meaning mapper cut off at max_tokens: sent again as the same request with ${b2.max_tokens} tokens (first ${b1.max_tokens}), the DETAIL kept`);
    else { console.log(`FAIL meaning mapper cut-off retry: ${JSON.stringify({ r, b1: b1 && { max: b1.max_tokens, n: b1.messages.length }, b2: b2 && { max: b2.max_tokens, n: b2.messages.length } })}`); failed++; }
  }
  // The build line (BUILD_INFO): the manifest version, store (update_url set) / unpacked, and for an unpacked clone the
  // branch and short commit from .git/HEAD; a folder without .git just says unpacked.
  {
    const want = [
      ["Application Autofill 9.9.9 (unpacked, main 0123456)", () => {}],
      ["Application Autofill 9.9.9 (unpacked, detached 89abcde)", () => { ownFiles = { ".git/HEAD": "89abcdef0123456789abcdef0123456789abcdef" }; }],
      ["Application Autofill 9.9.9 (unpacked, fix 0123456)", () => { ownFiles = { ".git/HEAD": "ref: refs/heads/fix", ".git/packed-refs": "# pack-refs with: peeled\n0123456789abcdef0123456789abcdef01234567 refs/heads/fix\n" }; }],
      ["Application Autofill 9.9.9 (unpacked)", () => { ownFiles = {}; }],
      ["Application Autofill 9.9.9 (store)", () => { manifest.update_url = "https://clients2.google.com/service/update2/crx"; }],
    ];
    for (const [line, setup] of want) {
      setup();
      const r = await ctx.buildInfo();
      if (r?.line === line) console.log(`ok   build line: "${line}"`);
      else { console.log(`FAIL build line: wanted "${line}", got ${JSON.stringify(r)}`); failed++; }
    }
  }
  console.log(failed ? `background request check: ${failed} failed` : "background request check: all passed");
  process.exit(failed ? 1 : 0);
})();
