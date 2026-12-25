// The application tracker's rules (shared/trackrules.js), in Node: which addresses are the same job, what counts as a
// submission confirmation, the CSV file and the merges. Run by tests/run.ps1; by hand: node tests/track-rules.js
const path = require("path");
require(path.join(__dirname, "..", "shared", "trackrules.js"));
const T = globalThis.AAF_TRACK;

let bad = 0;
const check = (what, ok, detail = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || !detail ? "" : `: ${detail}`}`);
};
const eq = (what, a, b) => check(what, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} instead of ${JSON.stringify(b)}`);
const key = (u) => T.jobUrl(u)?.key ?? null;
const U1 = "0a1b2c3d-1111-4222-8333-444455556666";
const U2 = "0a1b2c3d-1111-4222-8333-444455557777";

// --- one job, many addresses
const SAME = {
  workday: [
    "https://acme.wd5.myworkdayjobs.com/en-US/Careers/job/New-York-NY/Data-Engineer_R-1001",
    "https://acme.wd5.myworkdayjobs.com/Careers/job/New-York-NY/Data-Engineer_R-1001?source=LinkedIn&utm_campaign=x",
    "https://acme.wd5.myworkdayjobs.com/en-US/Careers/job/New-York-NY/Data-Engineer_R-1001/apply/applyManually?src=JB-10",
    "https://acme.wd5.myworkdayjobs.com/en-US/Careers/job/Data-Engineer_R-1001/apply/useMyLastApplication#top",
    "https://acme.wd5.myworkdayjobs.com/en-US/Careers/details/Data-Engineer_R-1001?q=data",
  ],
  "workday, tenant in the path": ["https://wd1.myworkdaysite.com/en-US/recruiting/acme/Careers/job/NYC/Analyst_R2", "https://wd1.myworkdaysite.com/recruiting/acme/Careers/job/NYC/Analyst_R2/apply"],
  greenhouse: [
    "https://job-boards.greenhouse.io/acme/jobs/4100001",
    "https://job-boards.greenhouse.io/acme/jobs/4100001?gh_src=abc123&utm_source=x#app",
    "https://boards.greenhouse.io/acme/jobs/4100001/confirmation",
    "https://boards.greenhouse.io/embed/job_app?for=acme&token=4100001&gh_src=abc",
    "https://www.acme.example/careers/data-engineer?gh_jid=4100001",
  ],
  ashby: [`https://jobs.ashbyhq.com/acme/${U1}`, `https://jobs.ashbyhq.com/acme/${U1}/application?utm_source=x&src=LinkedIn`, `https://www.acme.example/jobs?ashby_jid=${U1}`],
  lever: [`https://jobs.lever.co/acme/${U1}`, `https://jobs.lever.co/acme/${U1}/apply?lever-source=LinkedIn&lever-origin=applied`, `https://jobs.lever.co/acme/${U1}/thanks`],
  gem: ["https://jobs.gem.com/acme/am9icG9zdDox?src=x", "https://jobs.gem.com/acme/am9icG9zdDox/"],
  icims: [
    "https://careers-acme.icims.com/jobs/2001/data-engineer/job",
    "https://careers-acme.icims.com/jobs/2001/data-engineer/job?mode=apply&iis=LinkedIn&in_iframe=1",
    "https://careers-acme.icims.com/jobs/2001/login?in_iframe=1",
    "https://careers-acme.icims.com/jobs/candidate?jobId=2001&in_iframe=1",
  ],
  rippling: ["https://ats.rippling.com/acme/jobs/abc-1", "https://ats.rippling.com/en-GB/acme/jobs/abc-1/apply?step=application&jobBoardSource=x"],
  workable: ["https://apply.workable.com/acme/j/AB12CD34EF", "https://apply.workable.com/acme/j/AB12CD34EF/apply/?utm_medium=x", "https://apply.workable.com/j/ab12cd34ef"],
  yc: ["https://www.workatastartup.com/jobs/7001", "https://www.workatastartup.com/jobs/7001?ref=x"],
  "any other address": ["https://www.acme.example/careers/12/?utm_source=x&team=a&page=2#main", "https://acme.example/careers/12?page=2&team=a&ref=li&source=y", "acme.example/careers/12?team=a&page=2"],
};
for (const [what, urls] of Object.entries(SAME)) {
  const keys = [...new Set(urls.map((u) => T.keyOf({ url: u })))];
  check(`same job: ${what} (${urls.length} addresses)`, keys.length === 1, keys.join(" | "));
}
const DIFFERENT = [
  ["https://acme.wd5.myworkdayjobs.com/Careers/job/NYC/Data-Engineer_R-1001", "https://acme.wd5.myworkdayjobs.com/Careers/job/NYC/Data-Engineer_R-1002"],
  ["https://acme.wd5.myworkdayjobs.com/Careers/job/NYC/Data-Engineer_R-1001", "https://other.wd5.myworkdayjobs.com/Careers/job/NYC/Data-Engineer_R-1001"],
  ["https://boards.greenhouse.io/acme/jobs/4100001", "https://boards.greenhouse.io/acme/jobs/4100002"],
  ["https://boards.greenhouse.io/acme/jobs/4100001", "https://boards.eu.greenhouse.io/acme/jobs/4100001"],
  [`https://jobs.ashbyhq.com/acme/${U1}`, `https://jobs.ashbyhq.com/acme/${U2}`],
  ["https://careers-acme.icims.com/jobs/2001/a/job", "https://careers-other.icims.com/jobs/2001/a/job"],
  ["https://acme.example/careers?id=1", "https://acme.example/careers?id=2"],
  ["https://www.acme.example/careers/apply?gh_jid=4100001&utm_source=x", "https://www.acme.example/careers/apply?gh_jid=4100002&utm_source=x"],
  // Not surely tracking: kept.
  ...["codes", "recruiterId", "embed", "mobile", "hashed", "sources", "req", "jid", "tracking_job"].map((k) => [`https://acme.example/careers?${k}=1`, `https://acme.example/careers?${k}=2`]),
];
for (const [a, b] of DIFFERENT) check(`different jobs: ${a.replace("https://", "").slice(0, 60)}`, T.keyOf({ url: a }) !== T.keyOf({ url: b }), T.keyOf({ url: a }));
for (const u of ["https://acme.wd5.myworkdayjobs.com/en-US/Careers", "https://acme.wd5.myworkdayjobs.com/en-US/Careers/userHome", "https://careers-acme.icims.com/jobs/search?ss=1", "https://apply.workable.com/acme/", "https://job-boards.greenhouse.io/acme"]) eq(`no job in ${u.replace("https://", "")}`, key(u), "");
for (const u of ["file:///C:/page.html", "javascript:alert(1)", "about:blank", "", "not an address"]) eq(`not a web address: "${u}"`, T.jobUrl(u), null);
eq("the kept address drops tracking and apply steps", T.jobUrl("https://acme.wd5.myworkdayjobs.com/en-US/Careers/job/NYC/Data-Engineer_R-1001/apply/applyManually?source=x").url, "https://acme.wd5.myworkdayjobs.com/en-US/Careers/job/NYC/Data-Engineer_R-1001");
eq("the kept address of an embedded Greenhouse form is the board's page", T.jobUrl("https://boards.greenhouse.io/embed/job_app?for=acme&token=4100001").url, "https://boards.greenhouse.io/acme/jobs/4100001");
eq("Workday's address names the role", T.jobUrl("https://acme.wd5.myworkdayjobs.com/Careers/job/NYC/Data-Engineer--New-Grad_R-1001").role, "Data Engineer New Grad");
eq("iCIMS's address names company and role", [T.jobUrl("https://careers-acme.icims.com/jobs/2001/data-engineer/job").company, T.jobUrl("https://careers-acme.icims.com/jobs/2001/data-engineer/job").role], ["Acme", "Data Engineer"]);

// --- confirmation text
for (const s of ["Thank you for applying!", "Thanks for applying to Acme. We'll be in touch if there's a match.", "Your application has been submitted.", "Your application was successfully submitted!", "We've received your application.", "We have received your application and will review it.", "Thank you for submitting your application", "You have successfully applied", "Success! Your application has been received"]) check(`a confirmation: ${s}`, !!T.confirmText(s));
for (const s of ["Submit application", "Once your application has been submitted, you can't edit it.", "Your application could not be submitted", "Your application was not submitted. Please fix the errors.", "Please review before your application is submitted", "You have already submitted your application", "Thank you for your interest in Acme", "After we have received your application we will email you", "Application submitted", "How did you hear about us?"]) check(`no confirmation: ${s}`, !T.confirmText(s), T.confirmText(s));
check("a heading's short status counts", !!T.confirmText("Application submitted", { short: true }) && !!T.confirmText("Application received!", { short: true }) && !T.confirmText("Application", { short: true }));
eq("confirmation addresses", [`https://jobs.lever.co/acme/${U1}/thanks`, "https://boards.greenhouse.io/acme/jobs/1/confirmation", `https://jobs.lever.co/acme/${U1}/apply`, "https://acme.example/thanks"].map(T.confirmationUrl), [true, true, false, false]);

// --- entries
const day = (d) => Date.UTC(2026, 10, d, 15);
const list = [];
const GH = "https://job-boards.greenhouse.io/acme/jobs/4100001";
check("a first fill adds", T.recordFill(list, { company: "Acme", role: "Data Engineer", url: `${GH}?gh_src=1`, portal: "Greenhouse" }, day(1)).added && list.length === 1);
const again = T.recordFill(list, { company: "Acme Inc", role: "Other title", url: "https://boards.greenhouse.io/embed/job_app?for=acme&token=4100001", portal: "Greenhouse" }, day(5));
eq("a refill changes the last-filled day only", [again.added, list.length, list[0].company, list[0].role, T.dayOf(list[0].filledAt), T.dayOf(list[0].lastFilledAt), list[0].status], [false, 1, "Acme", "Data Engineer", "2026-11-01", "2026-11-05", "filled"]);
T.markSubmitted(list, T.keyOf({ url: GH }), day(6));
eq("submitted", [list[0].status, T.dayOf(list[0].submittedAt)], ["submitted", "2026-11-06"]);
eq("Undo: back to filled, no date", [T.undoSubmitted(list, T.keyOf({ url: GH })).changed, list[0].status, list[0].submittedAt], [true, "filled", ""]);
const dated = [{ ...list[0], submittedAt: new Date(day(2)).toISOString() }];
const before = { status: dated[0].status, submittedAt: dated[0].submittedAt };
T.markSubmitted(dated, T.keyOf({ url: GH }), day(6));
eq("Undo with what it was: the exact status and date", [T.undoSubmitted(dated, T.keyOf({ url: GH }), before).changed, dated[0].status, dated[0].submittedAt], [true, "filled", before.submittedAt]);
eq("Undo with an unusable status: filled, no date", T.undoSubmitted([{ ...list[0], status: "submitted", submittedAt: before.submittedAt }], T.keyOf({ url: GH }), { status: "nonsense" }).entry.submittedAt, "");
T.markSubmitted(list, T.keyOf({ url: GH }), day(6));
list[0] = T.setStatus(list[0], "interviewing", day(7));
eq("Undo never takes a later status back", [T.undoSubmitted(list, T.keyOf({ url: GH })).changed, list[0].status], [false, "interviewing"]);
check("Undo with no entry: null", T.undoSubmitted(list, "greenhouse/9") === null);
T.markSubmitted(list, T.keyOf({ url: GH }), day(8));
eq("a later status is never taken back", [list[0].status, T.dayOf(list[0].submittedAt)], ["interviewing", "2026-11-06"]);
eq("back to filled clears the submitted date", T.setStatus(list[0], "filled").submittedAt, "");
check("no entry to mark: null", T.markSubmitted(list, "greenhouse/9") === null);
const merged = T.mergeEntry({ ...list[0], notes: "mine" }, { company: "Theirs", notes: "theirs", filledAt: new Date(day(0)).toISOString(), lastFilledAt: new Date(day(9)).toISOString(), status: "offer" });
eq("a backup's entry fills blanks, yours win", [merged.company, merged.notes, T.dayOf(merged.filledAt), T.dayOf(merged.lastFilledAt), merged.status], ["Acme", "mine", "2026-10-31", "2026-11-09", "interviewing"]);
eq("an unusable address isn't kept", T.clean({ company: "A", role: "B", url: "javascript:alert(1)" }).url, "");

// --- the list itself: one row per job
const rowsFor = (...urls) => {
  const l = [];
  for (const url of urls) T.recordFill(l, { company: "Acme", role: "Analyst", url }, day(1));
  return l.map((e) => e.url);
};
const PAGE = "https://www.acme.example/careers/job";
eq("two jobs on one company page that differ only by gh_jid: two rows, each with its gh_jid", rowsFor(`${PAGE}?gh_jid=4100001&gh_src=x`, `${PAGE}?gh_jid=4100002&gh_src=x`, `${PAGE}?utm_source=y&gh_jid=4100001`), [`${PAGE}?gh_jid=4100001`, `${PAGE}?gh_jid=4100002`]);
eq("an Ashby posting and its /application page: one row", rowsFor(`https://jobs.ashbyhq.com/acme/${U1}`, `https://jobs.ashbyhq.com/acme/${U1}/application`), [`https://jobs.ashbyhq.com/acme/${U1}`]);
eq("the other way round: the same row", rowsFor(`https://jobs.ashbyhq.com/acme/${U1}/application/?ref=x`, `https://jobs.ashbyhq.com/acme/${U1}`), [`https://jobs.ashbyhq.com/acme/${U1}`]);
eq("a Lever posting and its /apply page: one row", rowsFor(`https://jobs.lever.co/acme/${U1}/apply?lever-source=x`, `https://jobs.lever.co/acme/${U1}`), [`https://jobs.lever.co/acme/${U1}`]);

// --- CSV
const tricky = { company: 'Acme, "Labs"', role: "=SUM(A1:A9)", url: GH, portal: "Greenhouse", filledAt: new Date(day(1)).toISOString(), lastFilledAt: new Date(day(5)).toISOString(), submittedAt: "", status: "filled", notes: "line one\nline two, with \"quotes\"\n-3 days" };
const csv = T.toCsv([tricky, { ...tricky, url: "https://jobs.gem.com/acme/x", company: "@acme", role: "'=already", notes: "+1 646-555-0100" }]);
check("BOM and CRLF", csv.startsWith("\uFEFFCompany,Role,Job URL,Portal,Date filled,Date submitted,Status,Notes\r\n") && csv.endsWith("\r\n"));
check("formula cells are escaped", csv.includes("'=SUM(A1:A9)") && csv.includes("'@acme") && csv.includes("'+1 646-555-0100") && !/(^|,)"?[=+@-]/m.test(csv.replace(/"line one[\s\S]*?days"/g, "x")));
check("quotes, commas and line breaks are quoted", csv.includes('"Acme, ""Labs""",') && csv.includes('"line one\nline two, with ""quotes""\n-3 days"'));
let plan = T.planCsv(csv, []);
eq("the file reads back as it was", [plan.add.length, plan.add[0].company, plan.add[0].role, plan.add[0].notes, T.dayOf(plan.add[0].filledAt), plan.add[1].company, plan.add[1].role, plan.add[1].notes], [2, tricky.company, tricky.role, tricky.notes, "2026-11-01", "@acme", "'=already", "+1 646-555-0100"]);
plan = T.planCsv(csv, plan.add);
eq("importing it again changes nothing", [plan.add.length, plan.update.length, plan.same], [0, 0, 2]);
const UUID2 = "0a1b2c3d-1111-4222-8333-444455557777";
for (const [raw, want] of [
  ["https://job-boards.greenhouse.io/acme/jobs/4100001?gh_src=abc&utm_source=li", "https://job-boards.greenhouse.io/acme/jobs/4100001"],
  ["https://boards.greenhouse.io/embed/job_app?for=acme&token=4100001&gh_src=abc", "https://boards.greenhouse.io/acme/jobs/4100001"],
  [`https://jobs.lever.co/acme/${UUID2}/apply?lever-source=LinkedIn`, `https://jobs.lever.co/acme/${UUID2}`],
  [`https://jobs.ashbyhq.com/acme/${UUID2}/application?utm_campaign=x`, `https://jobs.ashbyhq.com/acme/${UUID2}`],
  ["https://acme.wd5.myworkdayjobs.com/en-US/Careers/job/New-York-NY/Analyst_R-1001/apply/applyManually?source=LinkedIn", "https://acme.wd5.myworkdayjobs.com/en-US/Careers/job/New-York-NY/Analyst_R-1001"],
  ["https://apply.workable.com/acme/j/AB12CD34EF/apply/?utm_medium=x", "https://apply.workable.com/acme/j/AB12CD34EF/"],
  ["https://careers.example.com/job?id=7&utm_source=x&ref=y", "https://careers.example.com/job?id=7"],
]) {
  const got = T.parseCsv(T.toCsv([{ company: "Acme", role: "Analyst", url: raw, status: "filled" }]))[1][2];
  eq(`exported Job URL: ${raw.slice(8, 60)}`, got, want);
  eq("  and it is the same job as the original address", T.keyOf({ url: got }), T.keyOf({ url: raw }));
}
const oldFile = `\uFEFFCompany,Role,Portal,Job URL,Date filled,Date last filled,Date submitted,Status,Notes\r\nAcme,Analyst,Greenhouse,${GH},2026-11-01,2026-11-05,2026-11-06,submitted,hello\r\n`;
plan = T.planCsv(oldFile, []);
eq("a file exported before the column change still imports", [plan.add.length, plan.add[0].portal, plan.add[0].url, T.dayOf(plan.add[0].filledAt), T.dayOf(plan.add[0].lastFilledAt), T.dayOf(plan.add[0].submittedAt), plan.add[0].status, plan.add[0].notes], [1, "Greenhouse", T.jobUrl(GH).url, "2026-11-01", "2026-11-05", "2026-11-06", "submitted", "hello"]);
// Saved while "codes" was still dropped: the same link again is that entry, with its full address back.
const short = T.clean({ company: "Acme", role: "Analyst", url: "https://acme.example/careers", notes: "mine", status: "interviewing" });
const sameLink = "Job URL\nhttps://acme.example/careers?codes=A\n";
plan = T.planCsv(sameLink, [short]);
let after = T.applyPlan([short], plan);
eq("an entry saved with the older rule isn't lost or duplicated", after.map((e) => [e.url, e.notes, e.status]), [["https://acme.example/careers?codes=A", "mine", "interviewing"]]);
plan = T.planCsv(sameLink, after);
eq("and stays one entry the next time", [plan.add.length, plan.update.length, plan.same], [0, 0, 1]);
plan = T.planCsv(sameLink + "https://acme.example/careers?codes=B\n", [short]);
eq("two jobs that differ by it: the saved one and a new one", T.applyPlan([short], plan).map((e) => e.url), ["https://acme.example/careers?codes=A", "https://acme.example/careers?codes=B"]);
plan = T.planCsv(`Job URL;Status;Company;Notes\r\n${GH}?utm_source=x;Interviewing;;\r\n${GH};;;"a; b"\r\njobs.lever.co/acme/${U1}/apply;applied;Acme;\r\n;;No address;\r\n`, [T.clean(tricky)]);
eq("semicolons, one job twice in the file, blanks never clear", [plan.add.length, plan.update.length, plan.update[0].entry.status, plan.update[0].entry.notes, plan.update[0].entry.company, plan.add[0].status, plan.add[0].url, plan.skipped.map((x) => x.line)], [1, 1, "interviewing", "a; b", tricky.company, "submitted", `https://jobs.lever.co/acme/${U1}`, [5]]);
plan = T.planCsv(`Company,Role,Date submitted,Status,Job URL\nAcme,Analyst,11/6/2026,ghosted,javascript:alert(1)\n`, []);
eq("spreadsheet dates; an unknown status and a bad address are ignored and said", [T.dayOf(plan.add[0].submittedAt), plan.add[0].status, plan.add[0].url, plan.ignored.length], ["2026-11-06", "submitted", "", 2]);
for (const [what, t] of [["empty", ""], ["another file", "a,b\n1,2\n"], ["an unclosed quote", 'Company,Role\n"Acme,x\n']]) {
  let msg = "";
  try {
    T.planCsv(t, []);
  } catch (e) {
    msg = e.message;
  }
  check(`refused with a reason: ${what}`, !!msg);
}

// --- the company an address names, and entries whose company is their role
const co = (u) => T.jobUrl(u)?.company;
const ID = "0a1b2c3d-1111-4222-8333-444455556666";
eq("board slugs as names", [`https://ats.rippling.com/acme-labs-inc/jobs/${ID}/apply?jobBoardSlug=acme-labs-inc`, `https://ats.rippling.com/en-GB/acme-labs/jobs/${ID}`, `https://jobs.ashbyhq.com/acme%20labs/${ID}`, `https://jobs.lever.co/acme-llc/${ID}`, "https://boards.greenhouse.io/acme-ltd/jobs/1", "https://apply.workable.com/acme-trading-co/j/AB12/", "https://jobs.gem.com/acme-co-inc/x1", "https://acme-inc.wd5.myworkdayjobs.com/en-US/Careers/job/NYC/Data_R-1", "https://jobs.gem.com/costco/x1", "https://jobs.gem.com/co/x1"].map(co), ["Acme Labs", "Acme Labs", "Acme Labs", "Acme", "Acme", "Acme Trading", "Acme", "Acme", "Costco", "Co"]);
eq("never a company", ["", "Careers", "JOBS", "Apply", "Confirmation", "ai  engineer"].map((c) => T.companyOk(c, "AI Engineer")), Array(6).fill(false));
eq("a company", ["Acme", "Jobs For Good", "Apply Digital"].map((c) => T.companyOk(c, "AI Engineer")), [true, true, true]);
const wrong = [
  { company: "ai engineer", role: "AI Engineer", url: `https://ats.rippling.com/acme-labs-inc/jobs/${ID}`, notes: "mine", status: "offer" },
  { company: "AI Engineer", role: "AI Engineer", url: "https://boards.greenhouse.io/embed/job_app?token=1" },
  { company: "Acme", role: "AI Engineer", url: `https://ats.rippling.com/other/jobs/${ID}` },
  { company: "", role: "", url: `https://ats.rippling.com/other/jobs/${ID}` },
];
eq("repairs only those, from the address", [T.repairCompanies(wrong).map((r) => r.to), wrong.map((e) => e.company), wrong[0].notes, wrong[0].status], [["Acme Labs", ""], ["Acme Labs", "AI Engineer", "Acme", ""], "mine", "offer"]);
eq("a second start repairs nothing", T.repairCompanies(wrong).filter((r) => r.to).length, 0);
// --- two changes at once keep both
(async () => {
  let store = {};
  globalThis.chrome = { storage: { local: {
    get: async (ks) => (await new Promise((r) => setTimeout(r, 5)), Object.fromEntries(ks.filter((k) => k in store).map((k) => [k, structuredClone(store[k])]))),
    set: async (o) => (await new Promise((r) => setTimeout(r, 5)), void (store = { ...store, ...structuredClone(o) })),
  } } };
  await Promise.all([1, 2, 3].map((n) => T.change((s) => void T.recordFill(s.list, { url: `https://job-boards.greenhouse.io/acme/jobs/${n}` }))));
  eq("three fills at once are three entries", store.applications.length, 3);
  console.log(bad ? `tracker rules: ${bad} FAILED` : "tracker rules: all passed");
  process.exit(bad ? 1 : 0);
})();
