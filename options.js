const DEFAULT_DEGREE_OPTIONS = [
  "Bachelor of Engineering | BEng | B.E. | BE",
  "Bachelor's Degree | Bachelor's | Bachelors | Bachelor Degree",
  "Bachelor of Science | BS | B.S. | BSc",
  "Undergraduate",
].join("\n");

const NATIVE_LEVELS = "Native or Bilingual | Native | Fluent | Expert | Advanced";
// "None"-style levels first; if the company's scale has none, the lowest real level.
const NO_LITERACY_LEVELS = "None | No Proficiency | Not Applicable | Beginner | Elementary | Basic";

// Default school search keyword: the name without generic words ("Lakeview University" -> "Lakeview").
// Keep in sync with schoolKeyword in shared/profile.js.
const schoolKeyword = (school) =>
  String(school || "").replace(/\b(the|university|college|of|at|suny|cuny|state|institute|school)\b/gi, " ").replace(/[()]/g, " ").replace(/\s+/g, " ").trim() || String(school || "");

const DEFAULT_PROFILE = {
  firstName: "",
  lastName: "",
  preferredName: "",
  email: "",
  phone: "",
  // Ordered fallbacks, "|"-separated (keep the default in sync with shared/profile.js).
  phoneType: "Mobile | Cell | Cellular | Cell Phone | Mobile Phone | Home Cellular | Personal Cell | Personal Mobile",
  phoneCountry: "United States of America",
  address1: "",
  address2: "",
  city: "",
  state: "",
  zip: "",
  country: "United States of America",
  // How did you hear (dropdowns / search boxes): an ordered fallback list, first option that matches wins.
  source: "LinkedIn | Social Media | Job Board",
  // Free-text "how / where did you hear about this role" fields (dropdowns use `source`).
  hearText: "LinkedIn",
  linkedin: "",
  github: "",
  website: "",
  // Summary / About you boxes on application forms (blank = drafted from the resume, LinkedIn and notes).
  professionalSummary: "",
  resumeText: "",
  extraNotes: "",
  // One per line, "Name: what it shows best": drafts prefer these when they fit (background.js draftAI).
  projectsHighlight: "",
  // Pasted LinkedIn profile text: draft mode reads it for open-ended questions.
  linkedinText: "",
  // One blank entry each; your own entries are saved in Options (chrome.storage), never here.
  experiences: [
    { title: "", company: "", location: "", current: false, startMonth: "", startYear: "", endMonth: "", endYear: "", description: "" },
  ],
  education: [
    {
      school: "",
      schoolAliases: "",
      schoolSearch: "",
      degreeOptions: DEFAULT_DEGREE_OPTIONS,
      field: "",
      // Majors to accept when a list doesn't have yours ("|"-ordered; blank = your field alone).
      fieldFallbacks: "",
      gpa: "",
      startYear: "",
      endYear: "",
    },
  ],
  expectedGraduation: "",
  // Location / City autocomplete fields: type `search`, pick the first EXACT match from `matches` (else
  // leave for you). Keep in sync with DEFAULT_LOCATION in shared/profile.js.
  applicationLocation: { search: "", matches: "" },
  // Languages you speak: none by default (Options adds them; see the language fields there for the levels).
  languages: [],
  skills: "",
  // One per line (setup prefill fills it from the resume / LinkedIn; not used on forms yet).
  certifications: "",
  answers: {
    workAuth: "",
    sponsorship: "",
    over18: "",
    citizen: "",
    usPerson: "",
    relocate: "",
    clearance: "",
    travel: "Maximum",
    restrictions: "None",
    // No / Yes / Leave for me. Keep the default in sync with notReferred in shared/profile.js.
    referredByEmployee: "No",
    previousEmployers: "",
    // Office attendance: job locations you can commute to (|-separated). Keep in sync with
    // DEFAULT_OFFICE_METRO in shared/profile.js.
    officeMetro: "",
  },
  // racePrefs: ordered race options, overriding `race` when set (exact first, never another subgroup).
  eeo: { gender: "", hispanic: "", race: "", racePrefs: "", veteran: "", disability: "", lgbtq: "", transgender: "", lgbtqMember: "", birthMonth: "", communities: "" },
  // model: regular questions; draftModel: draft mode (open-ended answers). Keep the draft default in
  // sync with DEFAULT_DRAFT_MODEL in background.js.
  api: { key: "", model: "claude-haiku-5-5", draftModel: "claude-sonnet-5-5" },
};
const DEFAULT_SETTINGS = { useAI: true, learn: true, drafts: true, threshold: 0.75, notifyDone: true, learnNoReview: false, cleanParsedPanels: true };

const $ = (s) => document.querySelector(s);
const getPath = (o, p) => p.split(".").reduce((x, k) => (x == null ? x : x[k]), o);
const setPath = (o, p, v) => {
  const ks = p.split(".");
  let x = o;
  ks.slice(0, -1).forEach((k) => (x = x[k] ??= {}));
  x[ks.at(-1)] = v;
};
const merge = (d, s) => {
  const out = structuredClone(d);
  for (const [k, v] of Object.entries(s || {})) {
    out[k] = v && typeof v === "object" && !Array.isArray(v) && typeof d[k] === "object" && !Array.isArray(d[k]) ? merge(d[k], v) : v;
  }
  return out;
};

let profile, settings, learned, learnedDeleted;
const RULES = globalThis.AAF_LEARN_RULES;

function renderList(container, tplId, items) {
  const box = $(container);
  box.innerHTML = "";
  items.forEach((item) => addCard(box, tplId, item));
}
function addCard(box, tplId, item = {}) {
  const node = $(tplId).content.firstElementChild.cloneNode(true);
  node.querySelectorAll("[data-f]").forEach((el) => {
    const v = item[el.dataset.f];
    if (el.type === "checkbox") el.checked = !!v;
    else el.value = v ?? "";
  });
  node.querySelector(".rm").addEventListener("click", () => {
    // A suggested card (prefill.js) isn't in the profile yet: Remove discards the suggestion.
    if (node.classList.contains("suggested")) return globalThis.AAF_PREFILL?.discardCard(node.dataset.sid);
    node.remove();
    changed();
  });
  box.appendChild(node);
  return node;
}
// The cards Save saves: not suggestions from the resume (prefill.js) until they are accepted.
function readList(container) {
  return [...$(container).querySelectorAll(".card:not(.suggested)")].map((card) => {
    const o = {};
    card.querySelectorAll("[data-f]").forEach((el) => (o[el.dataset.f] = el.type === "checkbox" ? el.checked : el.value.trim()));
    return o;
  });
}

// The category tag for a learned entry (shared/learnrules.js): what it's about, or the rule that blocks it.
function tagFor(x) {
  const { category, blocked, chosen } = RULES.entryCategory(x);
  const wrap = document.createElement("span");
  const add = (text, cls, title = "") => {
    const el = document.createElement("span");
    el.className = "tag" + (cls ? " " + cls : "");
    el.textContent = text;
    el.title = title;
    el.style.marginRight = "4px";
    wrap.appendChild(el);
  };
  add(blocked ? `blocked: ${category}` : category, blocked ? "blocked" : "", blocked ? (chosen ? "You picked a category that is never reused: this entry isn't used for filling." : "A learning rule forbids this category: it's never used for filling.") : chosen ? "The category you picked." : "");
  if (x.coveredByRule) add("covered by rule", "blocked", "A rule answers this question now; the rule is used, not this entry.");
  if (RULES.garbledCompany(x)) add("garbled, re-check", "blocked", "An older version replaced ordinary capitalized words with [company], and the original wording wasn't kept: check it and delete it if it's wrong. It isn't reused for filling.");
  if (x.company) add(`only for ${x.company}`, "", "Names a company: reused only on that company's applications.");
  if (x.scopeFixed) add(`scope fixed (was "${x.scopeFixed.from}")`, "", `The company was read wrongly from the question before; now ${x.scopeFixed.to ? `"${x.scopeFixed.to}"` : "general (not a company)"}.`);
  return wrap;
}
// The category picker beside each entry (learned-answers review: "other" was overused and some were wrong): automatic
// (shared/learnrules.js `categoryOf`) or one you pick, saved at once. A rule's block can't be lifted here.
function categoryPicker(i) {
  const sel = document.createElement("select");
  sel.title = "Change the category (Automatic = what the rules say)";
  const auto = RULES.categoryOf(learned[i].q, learned[i].type, learned[i].a, "", learned[i].company, learned[i].ruleGaveUp);
  sel.add(new Option(`Automatic (${auto.category})`, ""));
  for (const c of RULES.CATEGORY_NAMES) sel.add(new Option(c, c));
  sel.value = learned[i].category || "";
  sel.disabled = auto.blocked;
  if (auto.blocked) sel.title = "A learning rule blocks this question; the category can't be changed.";
  sel.addEventListener("change", async () => {
    if (sel.value) learned[i].category = sel.value;
    else delete learned[i].category;
    await chrome.storage.local.set({ learned });
    renderLearned();
  });
  return sel;
}
// Pending review: learned since the last review, not reused until approved (Approve / Edit / Reject).
// The pending rows' answer boxes, by learned index (Approve all takes their edited text).
let pendingBoxes = new Map();
function renderPending() {
  const t = $("#learnedPending");
  t.innerHTML = "";
  pendingBoxes = new Map();
  const rows = learned.map((x, i) => [x, i]).filter(([x]) => x.pending);
  // The count in the Pending review heading (the side navigation shows the same number).
  $("#pendingCount").textContent = rows.length ? String(rows.length) : "";
  $("#pendingCount").hidden = !rows.length;
  $("#approveAll").disabled = $("#rejectAll").disabled = !rows.length;
  if (!rows.length) {
    t.innerHTML = '<tr><td class="hint">Nothing to review.</td></tr>';
    return;
  }
  for (const [x, i] of rows) {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td style="width:40%"></td><td style="width:1%"></td><td><textarea></textarea></td><td style="white-space:nowrap"><button class="ok">Approve</button> <button class="no">Reject</button></td>`;
    tr.children[0].textContent = x.q;
    tr.children[1].appendChild(tagFor(x));
    tr.children[1].appendChild(categoryPicker(i));
    const ta = tr.querySelector("textarea");
    ta.value = x.a;
    ta.title = "Edit the answer, then Approve";
    pendingBoxes.set(i, ta);
    tr.querySelector(".ok").addEventListener("click", async () => {
      learned[i] = { ...learned[i], a: ta.value, pending: false, updated: Date.now() };
      delete learned[i].pending;
      await chrome.storage.local.set({ learned });
      renderLearned();
    });
    tr.querySelector(".no").addEventListener("click", () => deleteLearned([i], "rejected in review"));
    t.appendChild(tr);
  }
}
function renderLearned() {
  renderPending();
  const t = $("#learned");
  t.innerHTML = "";
  $("#clearLearned").disabled = !learned.length;
  if (!learned.some((x) => !x.pending)) {
    t.innerHTML = '<tr><td class="hint">Nothing yet.</td></tr>';
    return;
  }
  learned.forEach((x, i) => {
    if (x.pending) return;
    const tr = document.createElement("tr");
    tr.innerHTML = `<td style="width:45%"></td><td style="width:1%"></td><td><textarea></textarea></td><td><button>Delete</button></td>`;
    tr.children[0].textContent = x.q;
    tr.children[1].appendChild(tagFor(x));
    tr.children[1].appendChild(categoryPicker(i));
    const ta = tr.querySelector("textarea");
    ta.value = x.a;
    ta.addEventListener("input", () => (learned[i].a = ta.value));
    tr.querySelector("button").addEventListener("click", () => deleteLearned([i]));
    t.appendChild(tr);
  });
}
// Skills not in a Workday site's list (shared by adapters/workday.js, `skillMisses`: { tenant: { key: { name, at } } }),
// skipped there for 7 days. Clear forgets them all.
async function renderSkillMisses() {
  const t = $("#skillMisses");
  let misses = {};
  try {
    ({ skillMisses: misses = {} } = await chrome.storage.local.get("skillMisses"));
  } catch {}
  const now = Date.now();
  const rows = Object.entries(misses).flatMap(([site, m]) => Object.values(m || {}).filter((x) => now - x.at < 7 * 864e5).map((x) => [site, x]));
  t.innerHTML = "";
  $("#clearSkillMisses").disabled = !rows.length;
  if (!rows.length) {
    t.innerHTML = '<tr><td class="hint">None.</td></tr>';
    return;
  }
  for (const [site, x] of rows) {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td></td><td></td><td class="hint" style="margin:0"></td>`;
    tr.children[0].textContent = site;
    tr.children[1].textContent = x.name;
    const days = Math.max(0, 7 - Math.floor((now - x.at) / 864e5));
    tr.children[2].textContent = `skipped there for ${days} more day${days === 1 ? "" : "s"}`;
    t.appendChild(tr);
  }
}
$("#clearSkillMisses").addEventListener("click", async () => {
  await chrome.storage.local.set({ skillMisses: {} });
  renderSkillMisses();
});
function renderDeleted() {
  const t = $("#learnedDeleted");
  t.innerHTML = "";
  if (!learnedDeleted.length) {
    t.innerHTML = '<tr><td class="hint">Nothing deleted in the last 30 days.</td></tr>';
    return;
  }
  learnedDeleted.forEach((x, i) => {
    const tr = document.createElement("tr");
    const days = Math.max(0, RULES.DELETED_DAYS - Math.floor((Date.now() - x.deletedAt) / 864e5));
    tr.innerHTML = `<td style="width:40%"></td><td style="width:1%"></td><td></td><td class="hint" style="margin:0"></td><td class="del-actions"><div class="stack"><button class="restore">Restore</button><button class="purge">Delete permanently</button></div></td>`;
    tr.children[0].textContent = x.q;
    tr.children[1].appendChild(tagFor(x));
    tr.children[2].textContent = x.a;
    tr.children[3].textContent = `${x.reason || "deleted"}; ${days} day${days === 1 ? "" : "s"} left`;
    tr.querySelector(".restore").addEventListener("click", () => restoreDeleted([i]));
    tr.querySelector(".purge").addEventListener("click", async () => {
      learnedDeleted.splice(i, 1);
      await chrome.storage.local.set({ learnedDeleted });
      renderDeleted();
    });
    t.appendChild(tr);
  });
}
// The Undo bar (8 s), for deletes, Clear all, Approve all and Reject all, and the Applications table's deletes
// (applications.js, which redraws its own table: `after`).
let undoTimer;
function showUndo(text, undo, after = () => (renderLearned(), renderDeleted())) {
  $("#undoText").textContent = text;
  $("#undo").style.display = "flex";
  clearTimeout(undoTimer);
  undoTimer = setTimeout(() => ($("#undo").style.display = "none"), 8000);
  $("#undoBtn").onclick = async () => {
    $("#undo").style.display = "none";
    clearTimeout(undoTimer);
    await undo();
    after();
  };
}
// Deleting (one entry or "Clear all") moves entries to Recently deleted right away, with an Undo button.
async function deleteLearned(indexes, reason = "deleted by you", text = "") {
  const now = Date.now();
  const moved = indexes.map((i) => ({ ...learned[i], deletedAt: now, reason }));
  learned = learned.filter((_, i) => !indexes.includes(i));
  learnedDeleted = RULES.pruneDeleted([...moved, ...learnedDeleted], now);
  await chrome.storage.local.set({ learned: learned.filter((x) => x.a !== ""), learnedDeleted });
  renderLearned();
  renderDeleted();
  showUndo(text || (moved.length === 1 ? "Learned answer deleted." : `${moved.length} learned answers deleted.`), async () => {
    const keys = new Set(moved.map((x) => x.deletedAt + "|" + x.q));
    learnedDeleted = learnedDeleted.filter((x) => !keys.has(x.deletedAt + "|" + x.q));
    learned = [...learned, ...moved.map(({ deletedAt, reason, ...x }) => x)];
    await chrome.storage.local.set({ learned, learnedDeleted });
  });
}
const pendingIndexes = () => learned.map((x, i) => (x.pending ? i : -1)).filter((i) => i >= 0);
const plural = (n) => `${n} answer${n === 1 ? "" : "s"}`;
// Approve all: every pending entry to Approved, with the text in its box (edits included). Undo puts them
// back as they were.
$("#approveAll").addEventListener("click", async () => {
  const idx = pendingIndexes();
  if (!idx.length || !confirm(`Approve ${plural(idx.length)}?`)) return;
  const before = idx.map((i) => [i, { ...learned[i] }]);
  const now = Date.now();
  for (const i of idx) {
    const { pending, ...x } = learned[i];
    learned[i] = { ...x, a: pendingBoxes.get(i)?.value ?? x.a, updated: now };
  }
  await chrome.storage.local.set({ learned });
  renderLearned();
  showUndo(`${plural(idx.length)} approved.`, async () => {
    const keys = new Set(before.map(([, x]) => x.q));
    learned = learned.filter((x) => !keys.has(x.q));
    learned.push(...before.map(([, x]) => x));
    await chrome.storage.local.set({ learned });
  });
});
// Reject all: every pending entry to Recently deleted ("rejected in review"), with Undo.
$("#rejectAll").addEventListener("click", () => {
  const idx = pendingIndexes();
  if (!idx.length || !confirm(`Reject ${plural(idx.length)}? They move to Recently deleted.`)) return;
  return deleteLearned(idx, "rejected in review", `${plural(idx.length)} rejected.`);
});
async function restoreDeleted(indexes) {
  const back = indexes.map((i) => learnedDeleted[i]);
  learnedDeleted = learnedDeleted.filter((_, i) => !indexes.includes(i));
  // A restored entry in a blocked category stays (the purge skips `restored`) but is never used for filling.
  learned = [...learned, ...back.map(({ deletedAt, reason, ...x }) => ({ ...x, restored: true }))];
  await chrome.storage.local.set({ learned, learnedDeleted });
  renderLearned();
  renderDeleted();
}
$("#clearLearned").addEventListener("click", () => learned.length && deleteLearned(learned.map((_, i) => i), "cleared with Clear all"));

async function load() {
  const s = await chrome.storage.local.get(["profile", "settings", "learned", "learnedDeleted", "resumeFile"]);
  profile = merge(DEFAULT_PROFILE, s.profile);
  if (s.profile?.experiences) profile.experiences = s.profile.experiences;
  if (s.profile?.education) profile.education = s.profile.education;
  // Migrate entries saved before aliases / degree steps existed: take the defaults for the same
  // school, otherwise turn the old single degree into a one-step list.
  for (const e of profile.education) {
    const def = DEFAULT_PROFILE.education.find((d) => d.school && d.school.toLowerCase() === (e.school || "").toLowerCase());
    if (e.schoolAliases == null) e.schoolAliases = def?.schoolAliases || "";
    // Add default aliases the saved entry is missing (Greenhouse's "Lakeland State University-Lakeview", ...).
    if (def) {
      const have = e.schoolAliases.toLowerCase().split("|").map((a) => a.trim());
      for (const a of def.schoolAliases.split("|").map((x) => x.trim())) if (!have.includes(a.toLowerCase())) e.schoolAliases += (e.schoolAliases ? " | " : "") + a;
    }
    // Blank keyword: the default for a known school, else derived from the name (same rule as shared/profile.js).
    if (!e.schoolSearch?.trim()) e.schoolSearch = def?.schoolSearch || schoolKeyword(e.school);
    if (!e.degreeOptions) e.degreeOptions = def?.degreeOptions || e.degree || "";
    // Blank fallbacks: the default list for the known school, else just the field itself.
    if (!e.fieldFallbacks?.trim()) e.fieldFallbacks = def?.fieldFallbacks || e.field || "";
  }
  // Blank settings show (and save) the real defaults, never empty boxes or placeholder text.
  profile.applicationLocation ??= {};
  if (!profile.applicationLocation.search?.trim()) profile.applicationLocation.search = DEFAULT_PROFILE.applicationLocation.search;
  if (!profile.applicationLocation.matches?.trim()) profile.applicationLocation.matches = DEFAULT_PROFILE.applicationLocation.matches;
  if (!profile.expectedGraduation?.trim()) profile.expectedGraduation = DEFAULT_PROFILE.expectedGraduation;
  profile.api ??= {};
  if (!profile.api.draftModel?.trim()) profile.api.draftModel = DEFAULT_PROFILE.api.draftModel;
  profile.eeo ??= {};
  if (!profile.hearText?.trim()) profile.hearText = DEFAULT_PROFILE.hearText;
  // A single saved value becomes the ordered list it always stood for (it, then Social Media, Job Board).
  if (!profile.source?.trim()) profile.source = DEFAULT_PROFILE.source;
  else if (!/\|/.test(profile.source)) profile.source = `${profile.source.trim()} | Social Media | Job Board`;
  profile.answers ??= {};
  if (!profile.answers.officeMetro?.trim()) profile.answers.officeMetro = DEFAULT_PROFILE.answers.officeMetro;
  // Securities licenses / registrations (FINRA, SIE, Series exams): a real default, None.
  if (!profile.answers.securitiesLicenses?.trim()) profile.answers.securitiesLicenses = "None";
  // Migrate the old single phone type ("Mobile") to the ordered fallback list.
  if (!profile.phoneType || /^mobile$/i.test(profile.phoneType.trim())) profile.phoneType = DEFAULT_PROFILE.phoneType;
  // Migrate languages saved before the combined/general proficiency existed.
  for (const l of profile.languages || []) {
    const def = DEFAULT_PROFILE.languages.find((d) => d.name.toLowerCase() === (l.name || "").toLowerCase());
    if (l.general == null && def) {
      l.general = def.general;
      l.generalReview = !!def.generalReview;
    }
  }
  settings = { ...DEFAULT_SETTINGS, ...(s.settings || {}) };
  learned = s.learned || [];
  learnedDeleted = RULES.pruneDeleted(s.learnedDeleted);
  document.querySelectorAll("[data-k]").forEach((el) => (el.value = getPath(profile, el.dataset.k) ?? ""));
  // Default on: a blank setting shows (and saves) Yes.
  if (!$('[data-k="answers.countCurrentIntern"]').value) $('[data-k="answers.countCurrentIntern"]').value = "Yes";
  renderRoleInterests();
  $("#threshold").value = settings.threshold;
  $("#notifyDone").checked = settings.notifyDone !== false;
  $("#cleanParsedPanels").checked = settings.cleanParsedPanels !== false;
  $("#learnNoReview").checked = !!settings.learnNoReview;
  renderList("#experiences", "#expTpl", profile.experiences);
  renderList("#education", "#eduTpl", profile.education);
  renderList("#languages", "#langTpl", profile.languages || []);
  renderLearned();
  renderSkillMisses();
  renderDeleted();
  $("#resumeName").textContent = s.resumeFile ? `Saved: ${s.resumeFile.name}` : "No resume saved yet";
  refreshText();
  setDirty(false); // the page now shows what's stored
  await globalThis.AAF_PREFILL?.show(); // suggestions from the resume not yet accepted or discarded
}

// Role interests: a fixed checklist of standard areas (shared/prefmap.js), empty by default.
function renderRoleInterests() {
  const box = $("#roleInterests");
  const mine = Array.isArray(profile.roleInterests) ? profile.roleInterests : [];
  box.textContent = "";
  for (const area of globalThis.AAF_PREFMAP?.ROLE_AREAS || []) {
    // The same checkbox row as everywhere (.check): the box, then its text as a block.
    const label = document.createElement("label");
    label.className = "check";
    label.style.fontWeight = "400";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.value = area;
    cb.checked = mine.includes(area);
    label.append(cb, Object.assign(document.createElement("span"), { textContent: area }));
    box.appendChild(label);
  }
}

// Character counts under the resume, LinkedIn and notes boxes, and text box sizes where the browser can't size them by
// their content (CSS field-sizing). Refreshed on typing, after load() and after a PDF's text is put in.
const GROWS = !globalThis.CSS?.supports?.("field-sizing", "content");
function grow(ta) {
  if (!GROWS || !ta.offsetParent) return;
  ta.style.height = "auto";
  ta.style.height = `${Math.min(ta.scrollHeight + 2, Math.round(innerHeight * 0.6))}px`;
}
function refreshText() {
  for (const el of document.querySelectorAll("[data-count]")) {
    const n = ($(`[data-k="${el.dataset.count}"]`)?.value || "").length;
    el.textContent = `${n.toLocaleString("en-US")} character${n === 1 ? "" : "s"}`;
  }
  if (GROWS) document.querySelectorAll("main section label > textarea").forEach(grow);
}
$("main").addEventListener("input", (e) => {
  if (e.target.tagName !== "TEXTAREA") return;
  const c = e.target.dataset.k && $(`[data-count="${e.target.dataset.k}"]`);
  if (c) refreshText();
  else grow(e.target);
});

// Saves the page into chrome.storage. Returns false (with the reason shown) when a value is invalid, so the setup
// guide's Next stays on its step.
async function save() {
  const at = changes; // edits made while this save runs keep the page "unsaved"
  const grad = $('[data-k="expectedGraduation"]').value.trim();
  if (grad && !/^\d{1,2}\/(\d{1,2}\/)?\d{4}$/.test(grad)) {
    $("#saved").textContent = "Not saved: expected graduation date must be MM/DD/YYYY or MM/YYYY";
    return false;
  }
  const birth = $('[data-k="eeo.birthMonth"]').value.trim();
  if (birth && !/^(0?[1-9]|1[0-2])\/\d{4}$/.test(birth)) {
    $("#saved").textContent = "Not saved: birth month / year must be MM/YYYY";
    return false;
  }
  // A suggested value (prefill.js, outlined) isn't saved until it's accepted: the stored value stays.
  document.querySelectorAll("[data-k]").forEach((el) => !el.dataset.suggest && setPath(profile, el.dataset.k, el.value.trim()));
  if (profile.eeo) delete profile.eeo.ageRange; // replaced by Birth month / year
  profile.experiences = readList("#experiences");
  profile.education = readList("#education");
  profile.languages = readList("#languages");
  profile.roleInterests = [...document.querySelectorAll("#roleInterests input:checked")].map((el) => el.value);
  settings.threshold = Math.min(1, Math.max(0, parseFloat($("#threshold").value) || 0.75));
  settings.notifyDone = $("#notifyDone").checked;
  settings.cleanParsedPanels = $("#cleanParsedPanels").checked;
  settings.learnNoReview = $("#learnNoReview").checked;
  learned = learned.filter((x) => x.a !== "");
  await chrome.storage.local.set({ profile, settings, learned });
  if (changes === at) setDirty(false);
  $("#saved").textContent = "Saved";
  setTimeout(() => ($("#saved").textContent = ""), 2000);
  return true;
}

// Unsaved changes. During setup every change is saved on its own (500 ms after the last edit, at once after a PDF's
// text is put in its box), so a reload resumes the step with everything kept. Outside setup the Save button saves;
// until then "Unsaved changes" shows next to it and leaving the page asks first (beforeunload).
let dirty = false;
let changes = 0;
let autoTimer = null;
const inSetup = () => document.body.classList.contains("onboarding");
function setDirty(v) {
  dirty = v;
  $("#unsaved").hidden = !v || inSetup();
}
function changed() {
  changes++;
  setDirty(true);
  if (inSetup()) {
    clearTimeout(autoTimer);
    autoTimer = setTimeout(autoSave, 500);
  }
}
async function autoSave() {
  clearTimeout(autoTimer);
  autoTimer = null;
  if (dirty) await save();
}
// Edits that Save saves. Not: file inputs (the resume file is saved when chosen; the LinkedIn PDF only gives text),
// Pending review answer boxes (saved by Approve), learned-answer category pickers (saved when changed), and the
// Applications section (applications.js saves each change itself).
const savedBySave = (el) => el.type !== "file" && !el.closest("#secApps") && !el.closest("#learnedPending") && !(el.tagName === "SELECT" && el.closest("#learned"));
// Both: typing fires input, the browser's address autofill fires input and change (a change alone counts too).
for (const ev of ["input", "change"]) $("main").addEventListener(ev, (e) => savedBySave(e.target) && changed());
// The contact fields sit in a <form> only so the browser's address autofill fills them; it never submits (Save saves).
$("#contactForm").addEventListener("submit", (e) => e.preventDefault());
window.addEventListener("beforeunload", (e) => {
  if (!dirty) return;
  if (inSetup()) autoSave(); // a pending auto-save; ask anyway, it may not finish before the page goes
  e.preventDefault();
  e.returnValue = "";
});
document.addEventListener("visibilitychange", () => document.hidden && inSetup() && dirty && autoSave());

// The text read from a PDF is saved with the file, right away: during setup with the rest of the page (auto-save),
// outside setup only that text box (other edits still wait for Save).
async function saveMaterial(key, text) {
  if (inSetup()) {
    changed();
    return autoSave();
  }
  const { profile: stored = {} } = await chrome.storage.local.get("profile");
  stored[key] = text;
  profile[key] = text;
  await chrome.storage.local.set({ profile: stored });
}

$("#addExp").addEventListener("click", () => (addCard($("#experiences"), "#expTpl"), changed()));
$("#addEdu").addEventListener("click", () => (addCard($("#education"), "#eduTpl"), changed()));
$("#addLang").addEventListener("click", () => (addCard($("#languages"), "#langTpl"), changed()));
$("#save").addEventListener("click", save);
document.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === "s") {
    e.preventDefault();
    save();
  }
});

// Text read from a PDF (pdftext.js: the bundled pdf.js, in this browser) goes into the matching text box for review.
// A box that already holds other text is not overwritten: the status line offers to replace it. The text put in the
// box is saved at once (saveMaterial). Returns once that's done.
const lastPdfText = {};
async function textFromPdf(file, key, status) {
  const box = $(`[data-k="${key}"]`);
  status.className = "status";
  status.textContent = `Reading ${file.name}…`;
  let text;
  try {
    text = await globalThis.AAF_PDFTEXT.extract(await file.arrayBuffer());
  } catch (e) {
    status.className = "status err";
    status.textContent = `Couldn't read text from ${file.name} (${e?.message || e}). Paste the text below instead.`;
    return;
  }
  if (!text) {
    status.className = "status err";
    status.textContent = `No text found in ${file.name} (a scanned image?). Paste the text below instead.`;
    return;
  }
  const apply = async () => {
    box.value = text;
    lastPdfText[key] = text;
    refreshText();
    status.className = "status";
    await saveMaterial(key, text);
    status.textContent = `Read ${text.length} characters from ${file.name} (in this browser) and saved them. Review and edit them below${inSetup() ? " (changes save as you type)" : ", then Save"}.`;
  };
  const cur = box.value.trim();
  if (!cur || cur === lastPdfText[key]) return apply();
  status.textContent = `Read ${text.length} characters from ${file.name}. The box below already has text, kept as is. `;
  const b = Object.assign(document.createElement("button"), { type: "button", className: "linkbtn", textContent: "Replace it with the PDF's text" });
  b.addEventListener("click", apply);
  status.append(b);
}

// The resume file is saved when chosen, and a PDF's text right after it (textFromPdf), so a reload keeps both.
$("#resumeFile").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const dataUrl = await new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(file);
  });
  await chrome.storage.local.set({ resumeFile: { name: file.name, type: file.type, dataUrl } });
  $("#resumeName").textContent = `Saved: ${file.name}`;
  if (globalThis.AAF_PDFTEXT?.isPdf(file)) await textFromPdf(file, "resumeText", $("#resumeTextStatus"));
  else $("#resumeTextStatus").textContent = "Not a PDF: paste your resume's text below.";
});
// LinkedIn's "Save to PDF": only its text is kept (the LinkedIn profile text box), never the file.
$("#linkedinPdf").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (file) textFromPdf(file, "linkedinText", $("#linkedinTextStatus"));
});

async function exportBackup() {
  await save();
  await globalThis.AAF_APPS?.saveNotes();
  const data = await chrome.storage.local.get(["profile", "settings", "learned", "applications"]);
  if (data.profile?.api) data.profile.api.key = ""; // don't put the key in backups
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: "application-autofill-backup.json" });
  a.click();
  URL.revokeObjectURL(url);
}
$("#export").addEventListener("click", exportBackup);

// Clear fields: the profile (contact info, work history, education, answers, materials) and the saved resume file.
// The API key (with the model settings) and the learned answers stay unless their boxes are ticked. Settings (AI,
// learning, drafts toggles) and the classifier caches are kept. Afterwards the setup guide starts again.
async function clearProfile({ key = false, learnedToo = false } = {}) {
  const { profile: stored } = await chrome.storage.local.get("profile");
  const api = { ...(stored?.api || {}) };
  if (key) delete api.key;
  await chrome.storage.local.remove(["profile", "resumeFile", "prefill", ...(learnedToo ? ["learned", "learnedDeleted"] : [])]);
  await globalThis.AAF_PREFILL?.reset();
  if (Object.values(api).some((v) => v)) await chrome.storage.local.set({ profile: { api } });
  for (const id of ["#resumeFile", "#linkedinPdf"]) $(id).value = "";
  for (const id of ["#resumeTextStatus", "#linkedinTextStatus"]) $(id).textContent = "";
  for (const k of Object.keys(lastPdfText)) delete lastPdfText[k];
  await load();
  await globalThis.AAF_ONBOARDING?.restart();
}
const clearDlg = $("#clearDlg");
$("#clearAll").addEventListener("click", () => {
  $("#clearKey").checked = $("#clearLearnedToo").checked = false;
  $("#clearMsg").textContent = "";
  clearDlg.showModal();
  $("#clearCancel").focus();
});
$("#clearCancel").addEventListener("click", () => clearDlg.close());
$("#clearExport").addEventListener("click", async () => {
  await exportBackup();
  $("#clearMsg").textContent = "Backup exported (without the API key). You can clear now, or cancel.";
});
$("#clearConfirm").addEventListener("click", async () => {
  const btns = clearDlg.querySelectorAll("button");
  btns.forEach((b) => (b.disabled = true));
  try {
    await clearProfile({ key: $("#clearKey").checked, learnedToo: $("#clearLearnedToo").checked });
    clearDlg.close();
    $("#saved").textContent = "Profile cleared";
    setTimeout(() => ($("#saved").textContent = ""), 3000);
  } catch (e) {
    $("#clearMsg").textContent = `Couldn't clear: ${e?.message || e}`;
  } finally {
    btns.forEach((b) => (b.disabled = false));
  }
});

// Import: a dialog to choose what to take from the backup (importer.js); nothing is written before Import.
$("#import").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = ""; // the same file can be chosen again
  if (!file) return;
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    $("#importStatus").textContent = "That file isn't a valid backup (not JSON).";
    return;
  }
  await globalThis.AAF_IMPORT.open(data);
});

// onboarding.js waits for this before deciding whether to show the setup guide.
const optionsReady = load();
