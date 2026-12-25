// Options-page tests (tests/options/run.js): runs the scenario named in the URL (?s=<name>) against the real
// options.html (stub.js seeded the storage) and writes PASS / FAIL lines into <pre id="aaf-report"> between @@BEGIN
// and @@END. Fake data only.
(() => {
  const lines = JSON.parse(sessionStorage.getItem("__aafLines") || "[]"); // lines from before a reload
  const check = (name, ok, detail = "") => lines.push(`${ok ? "PASS" : "FAIL"} ${name}${ok && !detail ? "" : detail ? ` (${detail})` : ""}`);
  const $ = (s) => document.querySelector(s);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 10000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      try {
        if (fn()) return true;
      } catch {}
      await wait(50);
    }
    return false;
  };
  const store = () => window.__store;
  const guideOpen = () => !!$("#ob") && !$("#ob").hidden && document.body.classList.contains("onboarding");
  const title = () => $("#obTitle")?.textContent || "";
  const shown = () => [...document.querySelectorAll("main > section")].filter((s) => getComputedStyle(s).display !== "none").map((s) => s.id || "?").join(",");
  const val = (k) => $(`[data-k="${k}"]`)?.value ?? "(no field)";
  const type = (k, v) => {
    const el = $(`[data-k="${k}"]`);
    el.value = v;
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const bytes = (path) =>
    new Promise((res, rej) => {
      const x = new XMLHttpRequest();
      x.open("GET", path);
      x.responseType = "arraybuffer";
      x.onload = () => (x.status === 200 ? res(x.response) : rej(new Error(`HTTP ${x.status} for ${path}`)));
      x.onerror = () => rej(new Error(`can't load ${path}`));
      x.send();
    });
  const upload = async (sel, path, type) => {
    const name = path.split("/").pop();
    const dt = new DataTransfer();
    dt.items.add(new File([await bytes(path)], name, { type }));
    const input = $(sel);
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const click = (sel) => $(sel).click();
  // Checkbox / radio rows: the box on the left, its text a block beside it; every line of the text (wrapped ones too)
  // starts right of the box, and the box sits on the first line. Returns the rows that don't, and how many wrap.
  const rowLayout = (root) => {
    const bad = [];
    let wrapped = 0;
    for (const row of root.querySelectorAll(".check")) {
      const cb = row.querySelector(":scope > input[type=checkbox], :scope > input[type=radio]");
      if (!cb || !row.getClientRects().length) continue;
      const span = cb.nextElementSibling;
      const name = row.textContent.trim().slice(0, 40);
      if (!span || span.tagName !== "SPAN") {
        bad.push(`no text block: ${name}`);
        continue;
      }
      const c = cb.getBoundingClientRect();
      const r = document.createRange();
      r.selectNodeContents(span);
      const lines = [...r.getClientRects()].filter((x) => x.width > 0);
      const tops = [...new Set(lines.map((x) => Math.round(x.top)))];
      if (tops.length > 1) wrapped++;
      if (lines.some((x) => x.left < c.right + 6) || Math.abs(Math.min(...tops) - c.top) > 8) bad.push(name);
    }
    return { bad, wrapped };
  };
  // A backup file as the export writes it (fake data), chosen in the Import box.
  const BACKUP = {
    profile: {
      firstName: "Test", lastName: "Applicant", email: "backup@example.com", phone: "6465550100", address2: "Apt 4B",
      resumeText: "Backup resume text", extraNotes: "Notes from the backup", roleInterests: ["Backend"],
      experiences: [
        { title: "Software Engineer Intern", company: "Contoso", location: "Remote", current: false, startMonth: "6", startYear: "2026", endMonth: "8", endYear: "2026", description: "From the backup" },
        { title: "AI Engineer Intern", company: "Northwind", location: "Riverton, NJ", current: false, startMonth: "6", startYear: "2025", endMonth: "8", endYear: "2025", description: "" },
      ],
      education: [{ school: "Lakeview University", gpa: "3.8" }],
      languages: [{ name: "Italian", general: "Elementary" }],
      answers: { workAuth: "No", travel: "Maximum", noticePeriod: "2 weeks" },
      eeo: { gender: "Female" },
      api: { key: "sk-ant-backup-never-imported", model: "claude-haiku-5-5", draftModel: "claude-backup-model" },
    },
    settings: { threshold: 0.5, drafts: false },
    learned: [
      { q: "What is your T-shirt size?", a: "L", type: "dropdown" },
      { q: "Favorite color?", a: "Green", type: "text" },
      { q: "What are your salary expectations?", a: "Open", type: "text" },
      { q: "What is your favorite programming language?", a: "Python", type: "text" },
      { q: "Which code editor do you use most?", a: "A text editor", type: "text", pending: true },
    ],
    learnedDeleted: [{ q: "Old deleted question?", a: "x", type: "text", deletedAt: Date.now(), reason: "deleted by you" }],
  };
  const chooseBackup = async (obj) => {
    window.__before = JSON.stringify(store());
    $("#importStatus").textContent = "";
    const dt = new DataTransfer();
    dt.items.add(new File([JSON.stringify(obj)], "application-autofill-backup.json", { type: "application/json" }));
    $("#import").files = dt.files;
    $("#import").dispatchEvent(new Event("change", { bubbles: true }));
    await until(() => $("#importDlg").open || /backup/.test($("#importStatus").textContent), 3000);
  };
  const unsavedShown = () => !!$("#unsaved") && !$("#unsaved").hidden;
  // Would leaving the page ask first? (a beforeunload listener cancelled the event)
  const leaveAsks = () => {
    const e = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  };
  const settle = () => wait(300);

  // The Applications table: no word broken over two lines anywhere; everything but Company and Role on one line.
  function appLayout() {
    const lines = (n, from, to) => { const r = document.createRange(); r.setStart(n, from); r.setEnd(n, to); return new Set([...r.getClientRects()].filter((x) => x.width).map((x) => Math.round(x.top))).size; };
    const broken = [];
    const wrapped = [];
    for (const td of document.querySelectorAll("#appTable tr.app > td, #appTable th")) {
      const w = document.createTreeWalker(td, NodeFilter.SHOW_TEXT);
      for (let n; (n = w.nextNode()); ) {
        if (n.parentElement.closest(".sr, select")) continue;
        for (const m of n.data.matchAll(/\S+/g)) if (lines(n, m.index, m.index + m[0].length) > 1) broken.push(m[0]);
        if (td.classList.contains("fit") && lines(n, 0, n.length) > 1) wrapped.push(n.data);
      }
    }
    check("no word is broken over two lines", !broken.length, broken.join(", "));
    const one = [...document.querySelectorAll("#appTable tr.app > td")].filter((td) => td.cellIndex > 1);
    check("Portal, dates, Status, the link and the actions each stay on one line", !wrapped.length && one.length === 36 && one.every((td) => td.classList.contains("fit")), wrapped.join(", "));
    const row = $("#appTable tr.app");
    check("the link reads \u2197 Open", row.querySelector("a").textContent === "\u2197 Open", row.querySelector("a").textContent);
    const [co, role, portal] = [...row.children].map((x) => x.getBoundingClientRect().width);
    console.log(`columns: company ${Math.round(co)}, role ${Math.round(role)}, portal ${Math.round(portal)}`);
  }
  const SCENARIOS = {
    async empty() {
      check("guide opens on an empty profile", guideOpen());
      check("starts at step 1", /step 1 of 8/.test($("#obProgress").textContent) && title() === "Resume and LinkedIn", `${$("#obProgress").textContent} / ${title()}`);
      check("only the step's real section is shown", shown() === "secResume", shown());
      check("the step's fields are the real ones", !!$("#secResume.ob-on #resumeFile") && !!$('#secResume.ob-on [data-k="linkedinText"]') && !!$("#secResume.ob-on #linkedinPdf"));
      check("Back is disabled on step 1", $("#obBack").disabled);
      check("progress saved", store().onboarding?.step === 0, JSON.stringify(store().onboarding));
      check("Walk through setup link present, with its hint", $("#runSetup")?.textContent === "Walk through setup" && $("#runSetupHint")?.textContent === "Your answers are kept. To start over, use Clear fields.");
      check("Suggest fields from my resume is hidden while the setup guide is open", getComputedStyle($("#prefillRow")).display === "none");
      check("Skip setup present", !!$("#obSkipAll") && !$("#obSkipAll").hidden);
    },
    async "api-only"() {
      check("a profile with only the API key counts as empty", guideOpen());
    },
    async filled() {
      check("guide not shown on a filled profile", !guideOpen());
      check("all sections shown", !/^secResume$/.test(shown()) && shown().split(",").length >= 8, shown());
      check("no onboarding state written", !("onboarding" in store()), JSON.stringify(store().onboarding));
      // Help text below fields (not right under a heading) keeps a gap of about 12px in every section.
      const tight = [...document.querySelectorAll("main > section > p.hint")].filter((h) => {
        const prev = h.previousElementSibling;
        if (!prev || prev.matches("h2, .sugg-bar")) return false;
        return h.getBoundingClientRect().top - prev.getBoundingClientRect().bottom < 10;
      });
      check("help text below fields has a top margin in every section", !tight.length, tight.map((h) => `${h.closest("section").id || h.closest("section").querySelector("h2").textContent}: ${h.textContent.slice(0, 40)}`).join(" | "));
      $("#addLang").click(); // a language card (its "I am fluent" / "blue" rows)
      const page = rowLayout(document.querySelector("main"));
      check("every checkbox row on the page (settings, role interests, job and language cards) has its text beside the box", !page.bad.length && page.wrapped >= 1, `${page.bad.join(" | ")} (wrapped: ${page.wrapped})`);
      const gov = [...document.querySelectorAll("#secGov > p.hint")].at(-1);
      check("the government note sits 12px under its dropdowns", Math.round(gov.getBoundingClientRect().top - gov.previousElementSibling.getBoundingClientRect().bottom) === 12, String(gov.getBoundingClientRect().top - gov.previousElementSibling.getBoundingClientRect().bottom));
      check("Suggest fields from my resume shown outside setup, with its hint", getComputedStyle($("#prefillRow")).display !== "none" && $("#prefillBtn").textContent === "Suggest fields from my resume" && $("#prefillRow .hint").textContent === "Only fills empty fields; you review each suggestion.");
      // Materials: sub-cards Resume (file + text), LinkedIn (PDF right above its text), the suggest row, For Claude
      // (notes + projects); short bold labels with muted help text; character counts; boxes that grow up to 60vh.
      const order = [...$("#secResume").children].map((x) => x.id || x.className).join(",");
      check("materials in sub-cards: Resume, LinkedIn, the suggest row, For Claude", /^,cardResume,cardLinkedIn,after-cards,cardClaude$/.test(order), order);
      check("each upload sits in the card of its text", !!$('#cardResume #resumeFile') && !!$('#cardResume [data-k="resumeText"]') && !!$('#cardLinkedIn #linkedinPdf') && !!$('#cardLinkedIn [data-k="linkedinText"]') && !!$('#cardClaude [data-k="extraNotes"]') && !!$('#cardClaude [data-k="projectsHighlight"]'));
      const gapPx = Math.round($("#cardLinkedIn").getBoundingClientRect().top - $("#cardResume").getBoundingClientRect().bottom);
      check("24px between sub-cards, 16px inside", gapPx === 24 && getComputedStyle($("#cardResume")).paddingTop === "16px", `gap ${gapPx}, padding ${getComputedStyle($("#cardResume")).paddingTop}`);
      const lab = $('[data-k="resumeText"]').closest("label");
      check("short bold label, explanation as muted help under it", lab.firstChild.textContent.trim() === "Resume text" && getComputedStyle(lab.querySelector(".help")).fontWeight === "400" && getComputedStyle(lab).fontWeight === "600");
      const longLabels = [...document.querySelectorAll("main label")].filter((l) => !l.classList.contains("check") && (l.firstChild?.textContent || "").trim().length > 60);
      check("no long bold labels left (the explanation is help text)", !longLabels.length, longLabels.map((l) => l.firstChild.textContent.trim().slice(0, 50)).join(" | "));
      // Grids (fixed answers, government, self-ID, contact, the cards): the controls of one row line up at the bottom.
      $("#addExp").click();
      $("#addEdu").click();
      const ragged = [];
      for (const g of document.querySelectorAll("main .grid")) {
        const rows = {};
        for (const l of g.querySelectorAll(":scope > label:not(.check)")) {
          const c = l.querySelector(":scope > input, :scope > select, :scope > textarea");
          if (c && l.offsetParent) (rows[Math.round(l.getBoundingClientRect().top)] ||= []).push(Math.round(c.getBoundingClientRect().bottom));
        }
        for (const [top, b] of Object.entries(rows)) if (Math.max(...b) - Math.min(...b) > 1) ragged.push(`${g.closest("section").id || g.closest("section").querySelector("h2").textContent} row at ${top}: ${b.join("/")}`);
      }
      check("every grid row's controls line up at the bottom (labels / help above may differ)", !ragged.length, ragged.join(" | "));
      const rt = $('[data-k="resumeText"]');
      const six = rt.getBoundingClientRect().height;
      type("resumeText", "line\n".repeat(400));
      const big = rt.getBoundingClientRect().height;
      const cap = Math.round(innerHeight * 0.6);
      check("text boxes: six lines at least, grow with the text up to 60% of the window, then scroll", six >= 6 * 14 && big > six && Math.abs(big - cap) <= 2 && rt.scrollHeight > rt.clientHeight, `min ${six}, full ${big}, cap ${cap}`);
      check("character count under resume / LinkedIn / notes", $('[data-count="resumeText"]').textContent === "2,000 characters" && /^\d[\d,]* characters?$/.test($('[data-count="linkedinText"]').textContent) && /^\d[\d,]* characters?$/.test($('[data-count="extraNotes"]').textContent), $('[data-count="resumeText"]').textContent);
      click("#runSetup");
      await settle();
      check("Walk through setup opens step 1", guideOpen() && title() === "Resume and LinkedIn");
      check("the filled values are still shown", val("email") === "test@example.com");
    },
    async resume() {
      check("resumes at the saved step (5: Education and languages)", guideOpen() && title() === "Education and languages", title());
      check("Education and Languages sections shown", shown() === "secEdu,secLang", shown());
    },
    async skipped() {
      check("a skipped setup doesn't come back on its own", !guideOpen());
    },
    async pdf() {
      await upload("#resumeFile", "tests/options/fake-resume.pdf", "application/pdf");
      const got = await until(() => /Built an internal deploy CLI/.test(val("resumeText")), 15000);
      const rt = val("resumeText");
      lines.push(`INFO resume text:\n${rt.replace(/^/gm, "INFO | ")}`);
      const has = (t, s) => t.split("\n").includes(s);
      check("resume PDF text extracted into Resume text", got, JSON.stringify(rt.slice(0, 80)));
      check("resume: no blank line after every line (never two blank lines)", !/\n\s*\n\s*\n/.test(rt) && rt.split("\n").filter((l) => !l.trim()).length <= 6, `${rt.split("\n").filter((l) => !l.trim()).length} blank lines`);
      check("resume: name and contact lines", /^Test \(Tess\) Applicant\ntest@example\.com \| 646-555-0100 \| Springfield, NY \| github\.com\/test-applicant \| testapplicant\.dev\/portfolio\n/.test(rt));
      check("resume: right-aligned dates / places stay on the title's line", /\nSoftware Engineer Intern \| Jun 2026 – Aug 2026\nContoso \| New York, NY\n/.test(rt) && has(rt, "Lakeview University | Expected May 2027"));
      check("resume: a wrapped bullet is one line (word-by-word pieces spaced)", has(rt, "• Built an internal deploy CLI used by three teams to ship services, cutting release time from two hours to fifteen minutes across staging and production."));
      check("resume: second bullet one line", rt.split("\n").some((l) => /^• Wrote retrieval .* evals\. Most regressions were then caught .* runs end-to-end on every pull request\.$/.test(l)));
      check("resume: no Page N of M footer", !/Page \d+ of \d+/i.test(rt));
      check("resume: entries separated by a blank line", /production\.\n• Wrote/.test(rt) && /semester\n\nTeaching Assistant \| Sep 2025 – Present\n/.test(rt));
      // After a bullet whose last line reaches the right edge, at the normal line spacing:
      check("resume: a bold title with its date is not appended to the bullet before it", /pull request\.\nAI Engineer Intern \| Jun 2025 – Aug 2025\nNorthwind \| Riverton, NJ\n/.test(rt));
      check("resume: a bold title without a date starts its own line", /compliance reviewers set\.\nResearch Assistant\n• Ran ablations/.test(rt));
      check("resume: a plain line back at the left margin starts its own line", /grant reports to the department\.\nLakeview Research Group, part-time during the spring semester\n/.test(rt));
      check("resume: \"Label: list\" lines stay separate (plain and bold labels)", /\nLanguages: Python, .* and PostgreSQL\nFrameworks: Node\.js, .* and NumPy\nTools: Docker, .*, Linux\n/.test(rt));
      check("resume: pieces with no space after a period get one (\"evals.Most\")", /ranking evals\. Most regressions/.test(rt) && !/evals\.Most/.test(rt));
      check("resume: no space added in a decimal, e.g., a link or an email", has(rt, "Notes: version 2.5, e.g.Docker, example.com/Guide, Tess.Applicant@example.com"));
      await until(() => store().resumeFile, 3000);
      check("resume file saved", store().resumeFile?.name === "fake-resume.pdf");
      check("status says it was read here", /Read \d+ characters from fake-resume\.pdf/.test($("#resumeTextStatus").textContent), $("#resumeTextStatus").textContent);
      await upload("#linkedinPdf", "tests/options/fake-linkedin.pdf", "application/pdf");
      const got2 = await until(() => /AI Engineer Intern/.test(val("linkedinText")), 15000);
      const lt = val("linkedinText");
      lines.push(`INFO LinkedIn text:\n${lt.replace(/^/gm, "INFO | ")}`);
      const at = (s) => lt.indexOf(s);
      check("LinkedIn PDF text extracted (both pages)", got2 && /Bachelor of Engineering/.test(lt));
      check("LinkedIn: no Page N of M footers", !/Page \d+ of \d+/i.test(lt));
      check("LinkedIn: never two blank lines in a row", !/\n\s*\n\s*\n/.test(lt));
      check("LinkedIn: main column not interleaved with the sidebar", /^Test Applicant\nComputer Engineering Student at Lakeview University\nSpringfield, New York, United States\n/.test(lt));
      check("LinkedIn: sidebar after all main content (page 2 included)", at("Summary") < at("Bachelor of Engineering") && at("Bachelor of Engineering") < at("Contact") && at("Contact") < at("Top Skills"), `${at("Summary")} ${at("Bachelor of Engineering")} ${at("Contact")} ${at("Top Skills")}`);
      check("LinkedIn: profile link rejoined", lt.includes("\nwww.linkedin.com/in/test-applicant-0a1b2c (LinkedIn)\n"));
      check("LinkedIn: email stays its own line", lt.includes("Contact\ntest@example.com\nwww.linkedin.com"));
      check("LinkedIn: sidebar lists stay one item per line", lt.includes("\nRetrieval-Augmented Generation\nPython\nDocker\ndeployhub.io\n") && lt.includes("(LinkedIn)\ntestapplicant.dev (Personal)\n"));
      check("LinkedIn: wrapped paragraph is one line, joined with a space", lt.split("\n").some((l) => /^Computer engineering student who builds .* offline evals\. Most of them end .* opens\.$/.test(l)));
      check("LinkedIn: a real hyphen kept across a line break", /one shared, nightly end-to-end regression report that the search team reviewed every morning\./.test(lt));
      check("LinkedIn: a list across a page break has no blank line inside", lt.includes("reviewed every morning.\n• Cut the nightly report runtime from forty minutes to six.\n• Wrote the on-call runbook for the evaluation jobs.\n• Presented the results to the search team leads.\n\nContoso\n"));
      check("LinkedIn: headings and entries keep their own lines", lt.includes("\nExperience\nNorthwind\nAI Engineer Intern\nJune 2025 - August 2025 (3 months)\n"));
      check("the LinkedIn PDF file itself is not stored", !Object.keys(store()).some((k) => /linkedin/i.test(k)), Object.keys(store()).join(","));
      // A box with the user's own text is not overwritten: the status offers to replace it.
      type("linkedinText", "My own pasted text");
      await upload("#linkedinPdf", "tests/options/fake-linkedin.pdf", "application/pdf");
      await until(() => /already has text/.test($("#linkedinTextStatus").textContent), 15000);
      check("own text kept, replace offered", val("linkedinText") === "My own pasted text" && !!$("#linkedinTextStatus button"));
      $("#linkedinTextStatus button").click();
      check("replace puts the PDF text in", /AI Engineer Intern/.test(val("linkedinText")));
      await until(() => /AI Engineer Intern/.test(store().profile?.linkedinText || ""), 3000);
      check("extracted texts are saved at once (setup), without Next", /Built an internal deploy CLI/.test(store().profile?.resumeText || "") && /AI Engineer Intern/.test(store().profile?.linkedinText || ""));
    },
    // Setup: extract a PDF and type in a field, reload without Next: the step, the file and the texts are kept. Then
    // Next, type on step 2, reload again: step 2 with the typed value.
    async "reload-setup"() {
      const phase = sessionStorage.getItem("__aafPhase") || "1";
      if (phase === "1") {
        await upload("#resumeFile", "tests/options/fake-resume.pdf", "application/pdf");
        await until(() => /Built an internal deploy CLI/.test(val("resumeText")), 15000);
        type("extraNotes", "Notes typed during setup");
        check("no Unsaved changes note during setup", !unsavedShown());
        await wait(800); // the 500 ms auto-save
        check("nothing unsaved after the auto-save: leaving doesn't ask", !leaveAsks());
        sessionStorage.setItem("__aafPhase", "2");
        return "reload";
      }
      if (phase === "2") {
        check("after a reload: setup resumes on step 1", guideOpen() && title() === "Resume and LinkedIn", title());
        check("after a reload: the resume file is kept", $("#resumeName").textContent === "Saved: fake-resume.pdf", $("#resumeName").textContent);
        check("after a reload: the extracted resume text is kept (no Next)", /Built an internal deploy CLI/.test(val("resumeText")) && /^Test \(Tess\) Applicant\n/.test(val("resumeText")));
        check("after a reload: a typed field is kept (auto-saved)", val("extraNotes") === "Notes typed during setup", JSON.stringify(val("extraNotes")));
        click("#obNext");
        await until(() => title() === "Claude API key (optional)");
        click("#obNext"); // no key: the contact details are suggested from the text
        await until(() => title() === "Contact info and links");
        type("address1", "1 Test Street");
        await wait(800);
        sessionStorage.setItem("__aafPhase", "3");
        return "reload";
      }
      check("after a second reload: setup resumes on the contact step", guideOpen() && title() === "Contact info and links", title());
      check("after a second reload: a value typed without Next is kept", val("address1") === "1 Test Street", JSON.stringify(val("address1")));
      check("and step 1's text too", /Built an internal deploy CLI/.test(val("resumeText")));
      check("suggestions not yet accepted come back after a reload, still unsaved", val("email") === "test@example.com" && $('[data-k="email"]').classList.contains("suggested") && store().profile?.email === "", JSON.stringify(store().profile?.email));
    },
    // Outside setup: an extracted PDF text is saved with it at once (only that box), so a reload keeps it.
    async "reload-outside"() {
      const phase = sessionStorage.getItem("__aafPhase") || "1";
      if (phase === "1") {
        check("setup not shown (filled profile)", !guideOpen());
        await upload("#linkedinPdf", "tests/options/fake-linkedin.pdf", "application/pdf");
        await until(() => /AI Engineer Intern/.test(store().profile?.linkedinText || ""), 15000);
        check("the extracted text alone leaves nothing unsaved", !unsavedShown() && !leaveAsks());
        check("only that box was written (other fields as stored)", store().profile?.email === "test@example.com" && store().profile?.resumeText === "Test Applicant, Lakeview University");
        sessionStorage.setItem("__aafPhase", "2");
        return "reload";
      }
      check("after a reload: the extracted LinkedIn text is kept", /AI Engineer Intern/.test(val("linkedinText")));
    },
    // Outside setup: an edit shows "Unsaved changes" and leaving asks first; Save clears both.
    async "leave-warns"() {
      check("nothing changed: no note, leaving doesn't ask", !unsavedShown() && !leaveAsks());
      type("email", "changed@example.com");
      check("an edit shows Unsaved changes next to Save", unsavedShown() && $("#unsaved").textContent === "Unsaved changes" && $(".bar #unsaved") !== null);
      check("leaving with unsaved changes asks first (beforeunload)", leaveAsks());
      await wait(800);
      check("outside setup nothing is saved on its own", store().profile?.email === "test@example.com");
      click("#save");
      await until(() => store().profile?.email === "changed@example.com");
      check("Save saves and clears the note", store().profile?.email === "changed@example.com" && !unsavedShown() && !leaveAsks());
      click("#addExp");
      check("adding a job card counts as a change", leaveAsks() && unsavedShown());
      click("#save");
      await settle();
      $("#experiences .card:last-child .rm").click();
      check("removing a card counts as a change", leaveAsks());
    },
    async next() {
      type("resumeText", "plain resume text without contact details");
      click("#obNext");
      await until(() => title() === "Claude API key (optional)");
      check("Next saves step 1", store().profile?.resumeText === "plain resume text without contact details", JSON.stringify(store().profile?.resumeText));
      check("step 2 is the API key, explained", title() === "Claude API key (optional)" && shown() === "secApi" && /bring your own key/.test($("#obBody").textContent) && /reads your resume and LinkedIn text into the next steps/.test($("#obBody").textContent), shown());
      check("progress saved as step 2", store().onboarding?.step === 1, JSON.stringify(store().onboarding));
      check("focus moves to the step title", document.activeElement === $("#obTitle"));
      click("#obNext");
      await until(() => title() === "Contact info and links");
      check("step 3 is contact info", shown() === "secInfo", shown());
      type("email", "test@example.com");
      await wait(200);
      check("an edit isn't saved before the 500 ms auto-save delay", store().profile?.email === "", JSON.stringify(store().profile?.email));
      await wait(600);
      check("an edit during setup is auto-saved (no Next)", store().profile?.email === "test@example.com", JSON.stringify(store().profile?.email));
      click("#obBack");
      await settle();
      check("Back goes to step 2", title() === "Claude API key (optional)");
      click("#obNext");
      await until(() => title() === "Contact info and links");
      click("#obNext");
      await until(() => title() === "Work experience and skills");
      check("step 4 is work experience and skills", shown() === "secWork,secSkills", shown());
      check("Next on step 3 saves the email", store().profile?.email === "test@example.com", JSON.stringify(store().profile?.email));
      click("#obSkipStep");
      await settle();
      check("Skip step goes on; step 5 is education and languages", title() === "Education and languages" && shown() === "secEdu,secLang", shown());
      type("expectedGraduation", "May 2027");
      click("#obNext");
      await settle();
      check("an invalid value keeps Next on the step", title() === "Education and languages" && /Not saved/.test($("#obMsg").textContent), `${title()} / ${$("#obMsg").textContent}`);
      type("expectedGraduation", "05/2027");
      click("#obNext");
      await until(() => title() === "Work authorization and fixed answers");
      check("then Next goes on", title() === "Work authorization and fixed answers" && shown() === "secFixed,secGov", shown());
      click("#obSkipStep");
      await settle();
      check("step 7 is self-identification", title() === "Self-identification (optional)" && shown() === "secEeo", shown());
      click("#obSkipStep");
      await settle();
      check("step 8 is Done", title() === "Done");
      click("#obSkipAll");
      await settle();
      check("Skip setup closes the guide", !guideOpen() && shown().split(",").length >= 8);
      check("Skip setup is remembered", store().onboarding?.finished === true && store().onboarding?.how === "skipped", JSON.stringify(store().onboarding));
    },
    async done() {
      await until(() => document.querySelectorAll("#obBody li").length > 5);
      check("step 8 shows a summary", title() === "Done" && shown() === "", `${title()} / ${shown()}`);
      const state = (what) => document.querySelector(`#obBody li[data-item="${what}"]`)?.dataset.state;
      check("summary: filled items", state("Name") === "filled" && state("Email") === "filled", `${state("Name")} ${state("Email")}`);
      check("summary: blank items", state("Phone") === "blank" && state("Resume file") === "blank" && state("Claude API key") === "blank" && state("Government / military history") === "blank");
      const li = (what) => document.querySelector(`#obBody li[data-item="${what}"]`);
      check("summary: some but not all set = partly filled, with Go to step (Address: city / state, no street / ZIP; 1 of 7 fixed answers)", state("Address") === "partial" && state("Work authorization and fixed answers") === "partial" && li("Address").querySelector(".tag").textContent === "partly filled" && !!li("Address").querySelector("button") && !!li("Work authorization and fixed answers").querySelector("button") && /1 of 7 set/.test(li("Work authorization and fixed answers").textContent));
      check("summary: blank only when nothing is set", li("Phone").querySelector(".tag").textContent === "blank" && state("Self-identification") === "blank");
      check("blank items link to their step", !!document.querySelector('#obBody li[data-item="Phone"] button'));
      document.querySelector('#obBody li[data-item="Phone"] button').click();
      await settle();
      check("Go to step opens Contact info", title() === "Contact info and links");
      await (async () => {
        for (let i = 0; i < 6; i++) {
          click("#obSkipStep");
          await settle();
        }
      })();
      check("back at Done, the button reads Finish", title() === "Done" && $("#obNext").textContent === "Finish" && $("#obSkipStep").hidden);
      click("#obNext");
      await settle();
      check("Finish closes and remembers it", !guideOpen() && store().onboarding?.finished === true && store().onboarding?.how === "done", JSON.stringify(store().onboarding));
    },
    // Setup with a key: both PDFs, the prefill after the API key step, suggestions accepted / discarded / edited, Next
    // accepting the rest, the invented job dropped, the date conflict flagged, fixed answers and self-ID untouched.
    async "prefill-setup"() {
      const sugg = (k) => $(`[data-k="${k}"]`).classList.contains("suggested");
      await upload("#resumeFile", "tests/options/fake-resume.pdf", "application/pdf");
      await until(() => /Built an internal deploy CLI/.test(store().profile?.resumeText || ""), 15000);
      await upload("#linkedinPdf", "tests/options/fake-linkedin.pdf", "application/pdf");
      await until(() => /AI Engineer Intern/.test(store().profile?.linkedinText || ""), 15000);
      click("#obNext");
      await until(() => title() === "Claude API key (optional)");
      type("api.key", "sk-ant-test-not-a-real-key");
      click("#obNext");
      await until(() => title() === "Contact info and links", 15000);
      const sent = window.__messages.filter((m) => m.type === "PREFILL");
      check("one Claude call (PREFILL) with the resume and LinkedIn texts", sent.length === 1 && sent[0].resumeHasContoso && sent[0].linkedinHasNorthwind, JSON.stringify(sent));
      const sum = $("#prefillSummary").textContent;
      check("summary: Filled N fields from your resume; review each step.", /^Filled \d+ fields from your resume; review each step\./.test(sum), sum);
      check("summary mentions the date conflict and what was left out", /dates that differ between your resume and LinkedIn/.test(sum) && /Left out \d+ items? not found in your text/.test(sum), sum);
      check("the left-out list names the invented job and bullet", /Quantum Widgets/.test(sum) && /forty engineers/.test(sum));
      click("#obBack");
      await until(() => title() === "Claude API key (optional)");
      click("#obNext");
      await until(() => title() === "Contact info and links");
      check("Back and Next again: no second Claude call, the step says why", window.__messages.filter((m) => m.type === "PREFILL").length === 1 && $("#prefillSummary").textContent.startsWith("Already filled from this resume;"), $("#prefillSummary").textContent);
      // Contact step: deterministic suggestions.
      const want = { firstName: "Test", lastName: "Applicant", preferredName: "Tess", email: "test@example.com", phone: "6465550100", linkedin: "https://www.linkedin.com/in/test-applicant-0a1b2c", github: "https://github.com/test-applicant", website: "https://testapplicant.dev/portfolio", city: "Springfield", state: "New York" };
      const wrong = Object.entries(want).filter(([k, v]) => val(k) !== v || !sugg(k)).map(([k]) => `${k}=${JSON.stringify(val(k))}`);
      check("contact details, links, city / state and the nickname as preferred first name suggested (outlined)", !wrong.length, wrong.join(" "));
      check("a domain-like tool in LinkedIn's Top Skills is never the website", !/deployhub/.test(val("website")));
      check("a section bar offers Accept all / Discard all", /10 suggestions from your resume/.test($("#secInfo .sugg-bar")?.textContent || ""), $("#secInfo .sugg-bar")?.textContent);
      await wait(800);
      check("suggestions are not saved before they're accepted (auto-save ignores them)", store().profile?.email === "" && store().profile?.firstName === "", JSON.stringify([store().profile?.email, store().profile?.firstName]));
      [...$('[data-k="email"]').closest("label").querySelectorAll(".sugg-ctl button")].find((b) => b.textContent === "Accept").click();
      await wait(800);
      check("Accept saves that field (auto-save during setup)", store().profile?.email === "test@example.com" && !sugg("email"));
      [...$('[data-k="phone"]').closest("label").querySelectorAll(".sugg-ctl button")].find((b) => b.textContent === "Discard").click();
      await settle();
      check("Discard empties the field", val("phone") === "" && !sugg("phone"));
      type("city", "Springfield Gardens");
      await wait(800);
      check("editing a suggestion makes it yours (saved as edited)", store().profile?.city === "Springfield Gardens" && !sugg("city"));
      click("#obNext");
      await until(() => title() === "Work experience and skills");
      check("Next accepts the step's remaining suggestions and saves them", store().profile?.firstName === "Test" && store().profile?.lastName === "Applicant" && store().profile?.github === "https://github.com/test-applicant" && store().profile?.state === "New York");
      check("a discarded suggestion stays out", store().profile?.phone === "");
      // Work step: cards.
      const cards = [...document.querySelectorAll("#experiences .card")];
      const titles = cards.map((c) => `${c.querySelector('[data-f="title"]').value} at ${c.querySelector('[data-f="company"]').value}`);
      check("five suggested job cards (one only on LinkedIn), most recent first, the blank template card gone", cards.length === 5 && cards.every((c) => c.classList.contains("suggested")) && titles[0] === "Teaching Assistant at Lakeview University", titles.join("; "));
      check("the invented job is dropped", !titles.some((t) => /Quantum|Chief Technology/.test(t)));
      const card = (co) => cards.find((c) => c.querySelector('[data-f="company"]').value === co);
      const f = (c, k) => (c.querySelector(`[data-f="${k}"]`).type === "checkbox" ? c.querySelector(`[data-f="${k}"]`).checked : c.querySelector(`[data-f="${k}"]`).value);
      check("the current job: I currently work here, no end date", f(card("Lakeview University"), "current") === true && f(card("Lakeview University"), "endYear") === "" && f(card("Lakeview University"), "startMonth") === "9");
      check("the date conflict is flagged on the card (the resume's dates filled in)", /LinkedIn says May 2026 – Aug 2026; your resume says Jun 2026 – Aug 2026/.test(card("Contoso").textContent) && f(card("Contoso"), "startMonth") === "6");
      check("the invented bullet is dropped, real bullets kept", !/forty engineers/.test(f(card("Contoso"), "description")) && /Built an internal deploy CLI/.test(f(card("Contoso"), "description")));
      check("the resume's wording wins (location)", f(card("Northwind"), "location") === "Riverton, NJ");
      // Descriptions: the resume's by default, a toggle where LinkedIn's differs, never picked by length.
      const nw = card("Northwind");
      const resumeNw = "Built a retrieval evaluation harness and a citation checker for the support pilot, so that every generated answer quoted its sources and followed the strict evidence rules that the compliance reviewers set.";
      const alt = () => nw.querySelector(".desc-alt");
      const altBtn = () => alt()?.querySelector("button");
      check("a merged job keeps the resume's description by default", f(nw, "description") === resumeNw);
      check("its card offers LinkedIn's instead, with both lengths", /Resume: 206 characters; LinkedIn: 370 characters\./.test(alt()?.textContent || "") && altBtn()?.textContent === "Use LinkedIn description instead", alt()?.textContent);
      altBtn().click();
      await settle();
      check("Use LinkedIn description instead puts LinkedIn's text in", /^Built an evaluation harness for a retrieval pipeline.*\nCut the nightly report runtime/s.test(f(nw, "description")) && altBtn()?.textContent === "Use resume description" && nw.classList.contains("suggested"));
      check("the chosen text is kept in the pending suggestion (not saved yet)", /Cut the nightly report runtime/.test(store().prefill?.cards?.find((c) => c.item.company === "Northwind")?.item.description || "") && !(store().profile?.experiences || []).some((e) => e.company === "Northwind"));
      check("a job only on LinkedIn uses LinkedIn's text, no toggle", f(card("Fabrikam"), "description") === "Tutored first-year students in introductory programming twice a week." && !card("Fabrikam").querySelector(".desc-alt"));
      check("a job only on the resume, or without a LinkedIn description: no toggle", !card("Lakeview University").querySelector(".desc-alt") && !card("Contoso").querySelector(".desc-alt"));
      check("skills: the resume's list only", sugg("skills") && /^Python, TypeScript, .*PostgreSQL, Node\.js, .*NumPy, Docker, .*Linux$/.test(val("skills")) && !/version|@|Retrieval|deployhub/.test(val("skills")), val("skills"));
      const liSkills = () => $('[data-extra="skillsLinkedIn"]');
      check("LinkedIn's Top Skills: a separate suggestion with only the ones the resume lacks", /Your LinkedIn Top Skills add: Retrieval-Augmented Generation, deployhub\.io\./.test(liSkills()?.textContent || "") && /Add to skills/.test(liSkills()?.textContent || ""), liSkills()?.textContent);
      check("certifications suggested: the certificate listed under Education, not the fellowship (its organization is a job), and LinkedIn's Machine Learning Foundations kept once in the resume's wording", sugg("certifications") && val("certifications") === "Online Certification in Machine Learning Foundations\nOnline Certification in Data Analytics, Litware Online Academy\nFake Cloud Practitioner", JSON.stringify(val("certifications")));
      await wait(800);
      check("cards aren't saved before they're accepted", !(store().profile?.experiences || []).some((e) => e.company), JSON.stringify(store().profile?.experiences));
      [...card("Lakeview Research Group").querySelectorAll(".sugg-ctl button")].find((b) => b.textContent === "Discard").click();
      await settle();
      [...$("#secWork .sugg-bar").querySelectorAll("button")].find((b) => b.textContent === "Accept all").click();
      await wait(800);
      const exps = store().profile?.experiences || [];
      check("Accept all saves the section's cards (with the description chosen); the discarded one stays out", exps.find((e) => e.company === "Northwind")?.description.startsWith("Built an evaluation harness") && exps.length === 4 && !exps.some((e) => e.company === "Lakeview Research Group") && exps.some((e) => e.company === "Contoso" && e.startMonth === "6"), JSON.stringify(exps.map((e) => e.company)));
      const nw2 = [...document.querySelectorAll("#experiences .card")].find((c) => c.querySelector('[data-f="company"]').value === "Northwind");
      nw2.querySelector(".desc-alt button").click();
      await wait(800);
      check("the toggle works after Accept too (saved as a change)", store().profile?.experiences?.find((e) => e.company === "Northwind")?.description === resumeNw && nw2.querySelector(".desc-alt button")?.textContent === "Use LinkedIn description instead");
      const ta = nw2.querySelector('[data-f="description"]');
      ta.value = "My own words about this internship.";
      ta.dispatchEvent(new Event("input", { bubbles: true }));
      check("after your own edit the toggle is gone (it never overwrites your text)", !nw2.querySelector(".desc-alt"));
      const co2 = [...document.querySelectorAll("#experiences .card")].find((c) => c.querySelector('[data-f="company"]').value === "Contoso");
      const cta = co2.querySelector('[data-f="description"]');
      cta.value = "x".repeat(2100);
      cta.dispatchEvent(new Event("input", { bubbles: true }));
      check("a description over 2,000 characters is warned about", !co2.querySelector(".desc-warn").hidden && /2,100 characters, over 2,000: Workday's Role Description/.test(co2.querySelector(".desc-warn").textContent));
      cta.value = "Short again.";
      cta.dispatchEvent(new Event("input", { bubbles: true }));
      check("the warning goes when it's back under", co2.querySelector(".desc-warn").hidden);
      [...$('[data-k="skills"]').closest("label").querySelectorAll(".sugg-ctl button")].find((b) => b.textContent === "Accept").click();
      await settle();
      liSkills().querySelectorAll("button")[1].click(); // Discard LinkedIn's
      await settle();
      click("#obNext");
      await until(() => title() === "Education and languages");
      check("the resume's skills accepted, LinkedIn's skipped", /^Python, .*Linux$/.test(store().profile?.skills || "") && !/Retrieval|deployhub/.test(store().profile?.skills || "") && store().profile?.certifications === "Online Certification in Machine Learning Foundations\nOnline Certification in Data Analytics, Litware Online Academy\nFake Cloud Practitioner", store().profile?.skills);
      const eduCards = [...document.querySelectorAll("#education .card")];
      check("only the degree is an education card (no certificate or fellowship cards)", eduCards.length === 1 && !/Litware|Fellowship|Certification/.test(eduCards.map((c) => c.querySelector('[data-f="school"]').value + c.querySelector('[data-f="degreeOptions"]').value).join(" ")), eduCards.map((c) => c.querySelector('[data-f="school"]').value).join("; "));
      const edu = $("#education .card.suggested");
      check("education suggested: school, degree steps led by the resume's B.E., field, dates (LinkedIn's start month fills the gap)", !!edu && edu.querySelector('[data-f="school"]').value === "Lakeview University" && /^Bachelor of Engineering \| BEng \| B\.E\. \| BE/.test(edu.querySelector('[data-f="degreeOptions"]').value) && edu.querySelector('[data-f="field"]').value === "Computer Engineering" && edu.querySelector('[data-f="startMonth"]').value === "8" && edu.querySelector('[data-f="startYear"]').value === "2023" && edu.querySelector('[data-f="endYear"]').value === "2027");
      check("expected graduation suggested from the degree in progress", sugg("expectedGraduation") && val("expectedGraduation") === "05/2027");
      check("a language suggested with its proficiency", $("#languages .card.suggested [data-f=name]")?.value === "Italian" && $("#languages .card.suggested [data-f=general]")?.value === "Elementary");
      const es = [...document.querySelectorAll("#languages .card")].find((c) => c.querySelector("[data-f=name]").value === "Spanish");
      const lf = (k) => es?.querySelector(`[data-f="${k}"]`);
      check("one overall level (Native or Bilingual): only Combined, I am fluent not ticked, the separate levels empty", lf("general")?.value === "Native or Bilingual" && lf("fluent")?.checked === false && ["comprehension", "overall", "reading", "speaking", "writing"].every((k) => lf(k).value === ""));
      check("the language card says to set reading / writing yourself", /Set reading\/writing yourself if they differ\./.test(es?.querySelector(".card-note")?.textContent || ""));
      click("#obNext");
      await until(() => title() === "Work authorization and fixed answers");
      const p = store().profile || {};
      check("Next saved education, graduation and languages", p.education?.length === 1 && p.education?.[0]?.school === "Lakeview University" && p.expectedGraduation === "05/2027" && p.languages?.[0]?.name === "Italian" && p.languages?.find((l) => l.name === "Spanish")?.fluent === false);
      const fixed = ["workAuth", "sponsorship", "citizen", "usPerson", "relocate", "clearance", "clearanceEligible"].filter((k) => p.answers?.[k]);
      const eeo = ["gender", "hispanic", "race", "veteran", "disability", "lgbtq", "transgender", "pronouns", "birthMonth"].filter((k) => p.eeo?.[k]);
      check("fixed answers and self-identification untouched", !fixed.length && !eeo.length && !document.querySelector("#secFixed .suggested, #secGov .suggested, #secEeo .suggested"), JSON.stringify({ fixed, eeo }));
      check("the API key is what was typed", p.api?.key === "sk-ant-test-not-a-real-key");
    },
    // The link and name rules on small texts (AAF_PREFILL.deterministic): where a website may come from, and nicknames.
    async "prefill-links"() {
      const d = (resume, linkedin = "") => AAF_PREFILL.deterministic(resume, linkedin);
      const site = (resume, linkedin) => d(resume, linkedin).website ?? null;
      check("header: a link with a path is a website", site("Test Applicant\ntest@example.com | testapplicant.dev/portfolio") === "https://testapplicant.dev/portfolio");
      check("header: www. and https:// links are websites", site("Test Applicant\nwww.testapplicant.dev") === "https://www.testapplicant.dev" && site("Test Applicant\nhttps://testapplicant.dev") === "https://testapplicant.dev");
      check("header: a bare domain is not (it could be a tool)", site("Test Applicant\ntest@example.com | testapplicant.dev") === null);
      check("an email's domain is not a website", site("Test Applicant\ntest@testapplicant.dev") === null);
      check("LinkedIn Top Skills: a domain-like tool is never the website", site("Test Applicant", "Contact\ntest@example.com\n\nTop Skills\ndeployhub.io\nPython") === null);
      check("a link in a sentence outside the header is not taken", site("Test Applicant\ntest@example.com\n\nEXPERIENCE\nShipped the dashboard at www.deployhub.io/demo for the team") === null);
      check("a skills line with a domain is not taken", site("Test Applicant\n\nSKILLS\nTools: deployhub.io, Docker") === null);
      check("a labeled line: Portfolio: / Website: (a bare domain is fine there)", site("Test Applicant\n\nPortfolio: testapplicant.dev") === "https://testapplicant.dev" && site("Test Applicant\n\nWebsite: https://testapplicant.dev/") === "https://testapplicant.dev/");
      check("LinkedIn Contact: a site LinkedIn tags (Personal) is taken", site("Test Applicant", "Contact\ntest@example.com\ntestapplicant.dev (Personal)\n\nTop Skills\nPython") === "https://testapplicant.dev");
      check("LinkedIn Contact: an untagged bare domain is not", site("Test Applicant", "Contact\ndeployhub.io\n\nTop Skills\nPython") === null);
      const n = (l) => {
        const x = d(l);
        return [x.firstName, x.preferredName, x.lastName].map((v) => v ?? "-").join("/");
      };
      check("First (Nickname) Last -> first, preferred, last", n("Test (Tess) Applicant\ntest@example.com") === "Test/Tess/Applicant", n("Test (Tess) Applicant"));
      check('First "Nickname" Last too', n('Test "Tess" Applicant') === "Test/Tess/Applicant" && n("Test “Tess” Applicant") === "Test/Tess/Applicant");
      check("a middle name before the last name", n("Test (Tess) Middle Applicant") === "Test/Tess/Applicant");
      check("no nickname: no preferred name", n("Test Applicant") === "Test/-/Applicant");
      const P = AAF_PREFILL;
      check("certifications: the same core name is one entry, the first (resume) wording kept", JSON.stringify(P.dedupeCerts(["Online Certification in Machine Learning Foundations", "Machine Learning Foundations"])) === JSON.stringify(["Online Certification in Machine Learning Foundations"]));
      check("certifications: generic words aside, either way round", JSON.stringify(P.dedupeCerts(["Data Analytics", "Certificate of Data Analytics (online course)"])) === JSON.stringify(["Data Analytics"]) && P.coreName("Online Certification in Machine Learning Foundations") === "machine learning foundations");
      check("certifications: different names both kept", P.dedupeCerts(["Machine Learning Foundations", "Cloud Security Basics", "Fake Cloud Practitioner"]).length === 3);
      check("an organization with a job card, by core name", P.sameOrg("Litware Online Academy", "Litware Academy") && P.sameOrg("Lakeview Research Group", "Lakeview Research Group") && !P.sameOrg("Litware Online Academy", "Northwind"));
    },
    // Setup without a key: the contact details from the text only; no Claude call, no cards, the summary says why.
    async "prefill-nokey"() {
      await upload("#resumeFile", "tests/options/fake-resume.pdf", "application/pdf");
      await until(() => /Built an internal deploy CLI/.test(store().profile?.resumeText || ""), 15000);
      click("#obNext");
      await until(() => title() === "Claude API key (optional)");
      click("#obNext");
      await until(() => title() === "Contact info and links", 15000);
      check("no Claude call without a key", !window.__messages.some((m) => m.type === "PREFILL"));
      check("contact details suggested from the text alone", val("preferredName") === "Tess" && val("website") === "https://testapplicant.dev/portfolio" && val("email") === "test@example.com" && val("phone") === "6465550100" && val("github") === "https://github.com/test-applicant" && val("city") === "Springfield" && val("state") === "New York" && val("firstName") === "Test");
      check("LinkedIn URL not suggested (not in the resume; no LinkedIn PDF)", val("linkedin") === "");
      check("the summary says a key would fill work history", /Add a Claude API key/.test($("#prefillSummary").textContent), $("#prefillSummary").textContent);
      check("no job / school cards suggested", !document.querySelector(".card.suggested"));
      check("skills still suggested (deterministic)", /^Python, /.test(val("skills")));
      click("#obBack");
      await until(() => title() === "Claude API key (optional)");
      click("#obNext");
      await until(() => title() === "Contact info and links");
      check("Back and Next again: the step says it already ran for this resume", $("#prefillSummary").textContent.startsWith("Already filled from this resume; upload a new one to get new suggestions."), $("#prefillSummary").textContent);
      check("and the pending suggestions are still shown", val("email") === "test@example.com" && $('[data-k="email"]').classList.contains("suggested"));
    },
    // Outside setup, a filled profile: "Fill from my resume" never overwrites a value (Replace is offered), doesn't add
    // a job or school already there, leaves fixed answers and self-ID alone; suggestions survive a reload unsaved.
    async "prefill-existing"() {
      const phase = sessionStorage.getItem("__aafPhase") || "1";
      if (phase === "1") {
        type("email", "mine@example.com");
        await upload("#linkedinPdf", "tests/options/fake-linkedin.pdf", "application/pdf");
        await until(() => /AI Engineer Intern/.test(val("linkedinText")), 15000);
        await upload("#resumeFile", "tests/options/fake-resume.pdf", "application/pdf");
        await until(() => /already has text/.test($("#resumeTextStatus").textContent), 15000);
        $("#resumeTextStatus button").click();
        await until(() => /Built an internal deploy CLI/.test(store().profile?.resumeText || ""));
        click("#prefillBtn");
        await until(() => /^Filled/.test($("#prefillStatus").textContent), 15000);
        const sum = $("#prefillStatus").textContent;
        check("summary outside setup", /^Filled \d+ fields? from your resume; review each step\./.test(sum) && /already in your profile, not added again/.test(sum) && /"Replace" is offered/.test(sum), sum);
        check("a value you typed is never overwritten", val("email") === "mine@example.com" && !$('[data-k="email"]').classList.contains("suggested"));
        check("an unchanged value gets no suggestion", val("firstName") === "Test" && !$('[data-k="firstName"]').closest("label").querySelector(".sugg-ctl"));
        const liCtl = $('[data-k="linkedin"]').closest("label").querySelector(".sugg-ctl");
        check("a different stored value: Replace offered, value kept", val("linkedin") === "https://www.linkedin.com/in/test-applicant" && /test-applicant-0a1b2c/.test(liCtl?.textContent || "") && /Replace/.test(liCtl?.textContent || ""));
        check("an empty field is suggested", val("github") === "https://github.com/test-applicant" && $('[data-k="github"]').classList.contains("suggested"));
        const cos = [...document.querySelectorAll('#experiences [data-f="company"]')].filter((el) => el.value === "Contoso");
        check("a job already in the profile isn't added again", cos.length === 1 && !cos[0].closest(".card").classList.contains("suggested"));
        check("a school already in the profile isn't added again", [...document.querySelectorAll('#education [data-f="school"]')].filter((el) => el.value === "Lakeview University").length === 1);
        check("other jobs are suggested", document.querySelectorAll("#experiences .card.suggested").length === 4);
        const sk = $('[data-k="skills"]');
        check("skills: the resume's suggested, LinkedIn's offered separately", sk.classList.contains("suggested") && !/Retrieval/.test(sk.value) && /Retrieval-Augmented Generation, deployhub\.io/.test($('[data-extra="skillsLinkedIn"]')?.textContent || ""));
        [...$('[data-extra="skillsLinkedIn"]').querySelectorAll("button")].find((b) => b.textContent === "Add to skills").click();
        await settle();
        check("Add to skills appends LinkedIn's (the resume's become yours with them)", /Linux, Retrieval-Augmented Generation, deployhub\.io$/.test(sk.value) && !sk.classList.contains("suggested") && !$('[data-extra="skillsLinkedIn"]') && unsavedShown(), sk.value);
        check("fixed answers and self-ID untouched on the page", $('[data-k="answers.workAuth"]').value === "Yes" && $('[data-k="answers.sponsorship"]').value === "No" && $('[data-k="eeo.gender"]').value === "" && !document.querySelector("#secFixed .suggested, #secEeo .suggested, #secGov .suggested"));
        check("nothing saved by the prefill itself", store().profile?.github === undefined || store().profile?.github === "");
        liCtl.querySelector("button").click(); // Replace
        await settle();
        check("Replace puts the resume's value in, as an unsaved change", val("linkedin") === "https://www.linkedin.com/in/test-applicant-0a1b2c" && unsavedShown());
        click("#save");
        await until(() => store().profile?.linkedin === "https://www.linkedin.com/in/test-applicant-0a1b2c");
        check("Save saves accepted values only, not pending suggestions", store().profile?.email === "mine@example.com" && !store().profile?.github && (store().profile?.experiences || []).length === 1, JSON.stringify({ github: store().profile?.github, n: store().profile?.experiences?.length }));
        sessionStorage.setItem("__aafPhase", "2");
        return "reload";
      }
      check("after a reload: pending suggestions are shown again, still unsaved", val("github") === "https://github.com/test-applicant" && $('[data-k="github"]').classList.contains("suggested") && document.querySelectorAll("#experiences .card.suggested").length === 4 && !store().profile?.github, JSON.stringify({ github: val("github"), sugg: $('[data-k="github"]').classList.contains("suggested"), cards: document.querySelectorAll("#experiences .card.suggested").length, stored: store().profile?.github, pending: store().prefill && Object.keys(store().prefill.fields) }));
      const nwr = [...document.querySelectorAll("#experiences .card")].find((c) => c.querySelector('[data-f="company"]').value === "Northwind");
      check("after a reload: the description toggle is still offered", /Use LinkedIn description instead/.test(nwr?.querySelector(".desc-alt")?.textContent || ""));
      check("after a reload: fixed answers still as stored", store().profile?.answers?.workAuth === "Yes" && store().profile?.answers?.clearance === "No");
    },
    // The browser's address autofill: the contact fields in a form with standard autocomplete tokens, never submitted;
    // an autofilled value (input / change, or a change alone) counts as an edit. Self-ID and the API key: off.
    async "autofill-outside"() {
      const TOKENS = { firstName: "given-name", lastName: "family-name", preferredName: "nickname", email: "email", phone: "tel", address1: "address-line1", address2: "address-line2", city: "address-level2", state: "address-level1", zip: "postal-code", country: "country-name" };
      const form = $("#contactForm");
      const bad = Object.entries(TOKENS).filter(([k, tok]) => {
        const el = $(`[data-k="${k}"]`);
        return el.getAttribute("autocomplete") !== tok || el.form !== form || !el.name || !el.id;
      });
      check("contact fields: in one form, with standard autocomplete tokens, names and ids", !!form && !bad.length, bad.map(([k]) => k).join(", "));
      const offs = [...document.querySelectorAll('[data-k^="eeo."], [data-k="api.key"]')];
      check("self-ID fields and the API key: autocomplete off", offs.length >= 13 && offs.every((el) => el.getAttribute("autocomplete") === "off"), String(offs.length));
      check("other My Information boxes don't invite autofill", ["phoneType", "phoneCountry", "source", "hearText", "linkedin", "github", "website", "applicationLocation.search"].every((k) => $(`[data-k="${k}"]`).getAttribute("autocomplete") === "off"));
      const sub = new Event("submit", { cancelable: true });
      form.dispatchEvent(sub);
      check("the form never submits", sub.defaultPrevented);
      check("nothing changed yet", !unsavedShown() && !leaveAsks());
      // Autofill as Chrome does it: the value, then input and change.
      for (const [k, v] of [["address1", "2 Sample Avenue"], ["city", "Riverton"], ["zip", "10002"]]) {
        const el = $(`[data-k="${k}"]`);
        el.value = v;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      }
      check("autofilled values: Unsaved changes, and leaving asks", unsavedShown() && leaveAsks());
      click("#save");
      await until(() => store().profile?.address1 === "2 Sample Avenue");
      check("Save stores the autofilled values", store().profile?.city === "Riverton" && store().profile?.zip === "10002" && !unsavedShown());
      const st = $('[data-k="state"]');
      st.value = "New Jersey";
      st.dispatchEvent(new Event("change", { bubbles: true }));
      check("a change event alone counts too", unsavedShown());
    },
    async "autofill-setup"() {
      check("setup is on the contact step", guideOpen() && title() === "Contact info and links", title());
      for (const [k, v] of [["firstName", "Test"], ["lastName", "Applicant"], ["address1", "1 Test Street"], ["zip", "10001"]]) {
        const el = $(`[data-k="${k}"]`);
        el.value = v;
        el.dispatchEvent(new Event("change", { bubbles: true })); // a change alone
      }
      await wait(800);
      check("autofilled values during setup are auto-saved", store().profile?.firstName === "Test" && store().profile?.address1 === "1 Test Street" && store().profile?.zip === "10001", JSON.stringify(store().profile && [store().profile.firstName, store().profile.address1]));
    },
    // Selective import: "only fill empty fields" into a filled profile (nothing you set changes), Settings unchecked
    // (untouched), cards added / merged without duplicates, learned answers deduplicated, deleted and blocked ones skipped.
    async "import-empty"() {
      await chooseBackup(BACKUP);
      check("choosing the file opens the import dialog (nothing written yet)", $("#importDlg").open && JSON.stringify(store()) === window.__before);
      check("the preview counts what's in it", /2 jobs, 1 school, 1 language/.test($("#impProfileCount").textContent) && /4 approved, 1 pending, 1 recently deleted/.test($("#impLearnedCount").textContent) && /Resume text/.test($("#impMaterialsCount").textContent), `${$("#impProfileCount").textContent} | ${$("#impLearnedCount").textContent}`);
      check("Only fill empty fields is the default, no warning", $('input[name="impMode"][value="empty"]').checked && $("#impWarn").hidden);
      const lay = rowLayout($("#importDlg"));
      check("import dialog: each checkbox / radio row keeps its text beside the box, wrapped lines indented", !lay.bad.length && lay.wrapped >= 2, `${lay.bad.join(" | ")} (wrapped: ${lay.wrapped})`);
      $("#impSettings").click(); // untick Settings
      click("#impGo");
      await until(() => !$("#importDlg").open);
      await settle();
      const p = store().profile;
      check("values you set are unchanged", p.email === "test@example.com" && p.resumeText === "Test Applicant, Lakeview University" && p.answers.workAuth === "Yes" && p.firstName === "Test");
      check("empty fields are filled from the backup", p.address2 === "Apt 4B" && p.extraNotes === "Notes from the backup" && p.answers.noticePeriod === "2 weeks" && p.eeo.gender === "Female" && JSON.stringify(p.roleInterests) === '["Backend"]');
      const co = p.experiences.filter((e) => e.company === "Contoso");
      check("a matching job isn't duplicated; its set fields stay, its empty ones fill", co.length === 1 && co[0].location === "New York, NY" && co[0].description === "From the backup");
      check("a new job, a new language are added; a matching school only gets its empty fields", p.experiences.some((e) => e.company === "Northwind") && p.experiences.length === 2 && p.languages.length === 1 && p.languages[0].name === "Italian" && p.education.length === 1 && p.education[0].gpa === "3.8");
      check("the API key is never imported", p.api.key === "sk-ant-test-not-a-real-key");
      check("an unticked category is untouched (Settings, models)", (store().settings?.threshold ?? 0.75) === 0.75 && store().settings?.drafts !== false && p.api.draftModel !== "claude-backup-model");
      const L = store().learned;
      check("learned: yours win on a duplicate", L.filter((x) => x.q === "What is your T-shirt size?").length === 1 && L.find((x) => x.q === "What is your T-shirt size?").a === "M");
      check("learned: nothing in your Recently deleted comes back", !L.some((x) => x.q === "Favorite color?"));
      check("learned: a never-learn question (pay) is skipped", !L.some((x) => /salary/i.test(x.q)));
      check("learned: new ones keep their status", L.find((x) => x.q === "What is your favorite programming language?")?.pending !== true && L.find((x) => x.q === "Which code editor do you use most?")?.pending === true);
      check("the backup's recently deleted join yours", store().learnedDeleted.some((x) => x.q === "Old deleted question?") && store().learnedDeleted.some((x) => x.q === "Favorite color?"));
      check("the page shows the imported values", val("address2") === "Apt 4B" && val("email") === "test@example.com");
      const sum = $("#importStatus").textContent;
      check("a summary of what happened", sum === "Filled 5 empty fields, added 1 job, added 1 language, updated 2 fields in matching cards, added 2 learned answers, skipped 3 duplicates, skipped 1 in your Recently deleted, skipped 1 that are never learned.", sum);
    },
    async "import-replace"() {
      await chooseBackup(BACKUP);
      $('input[name="impMode"][value="replace"]').click();
      const warn = $("#impWarn").textContent;
      check("Replace warns how many of your values change, and which", !$("#impWarn").hidden && /^Replace changes 4 of your values to the backup's: Email, Authorized to work in the US, Resume text, 1 in matching job \/ school \/ language cards\.$/.test(warn), warn);
      click("#impGo");
      await until(() => !$("#importDlg").open);
      await settle();
      const p = store().profile;
      check("the backup's values win", p.email === "backup@example.com" && p.resumeText === "Backup resume text" && p.answers.workAuth === "No");
      const co = p.experiences.filter((e) => e.company === "Contoso");
      check("a matching job takes the backup's values, still one card", co.length === 1 && co[0].location === "Remote");
      check("still never the API key; Settings ticked = imported (models too)", p.api.key === "sk-ant-test-not-a-real-key" && store().settings.threshold === 0.5 && store().settings.drafts === false && p.api.draftModel === "claude-backup-model");
      check("a fixed answer equal to its default is not pushed onto yours", p.answers.travel === "Maximum");
      check("summary", /^Filled 5 empty fields, replaced 3, added 1 job/.test($("#importStatus").textContent) && /settings imported\.$/.test($("#importStatus").textContent), $("#importStatus").textContent);
    },
    // Earliest start date (Fixed answers, next to Notice period): a date input stored as YYYY-MM-DD, saved, exported,
    // imported (only empty / replace) like the other fixed answers.
    async "start-date"() {
      const el = $('[data-k="answers.earliestStart"]');
      const notice = $('[data-k="answers.noticePeriod"]');
      check("Earliest start date is a date input in Fixed answers, right after Notice period", !!el && el.type === "date" && !!el.closest("#secFixed") && notice.closest("label").nextElementSibling === el.closest("label"));
      check("its help text", el.closest("label").querySelector(".help")?.textContent === "Used for start date / availability questions. Leave empty to answer them yourself.", el.closest("label").querySelector(".help")?.textContent);
      check("empty by default (no value stored)", el.value === "" && !store().profile.answers.earliestStart);
      el.value = "2027-06-01";
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      check("an edit counts as unsaved", unsavedShown());
      click("#save");
      await until(() => store().profile?.answers?.earliestStart === "2027-06-01");
      check("Save stores it as YYYY-MM-DD", store().profile.answers.earliestStart === "2027-06-01", store().profile.answers.earliestStart);
      let exported = null;
      const orig = URL.createObjectURL;
      URL.createObjectURL = (b) => { b.text().then((t) => (exported = t)); return orig.call(URL, b); };
      click("#export");
      await until(() => exported);
      URL.createObjectURL = orig;
      check("the backup export holds it", JSON.parse(exported || "{}").profile?.answers?.earliestStart === "2027-06-01");
      const BK = { profile: { firstName: "Test", answers: { earliestStart: "2027-09-15" } }, settings: {}, learned: [] };
      await chooseBackup(BK);
      click("#impGo");
      await until(() => !$("#importDlg").open);
      await settle();
      check("import, only empty fields: yours is kept", store().profile.answers.earliestStart === "2027-06-01" && el.value === "2027-06-01", store().profile.answers.earliestStart);
      await chooseBackup(BK);
      $('input[name="impMode"][value="replace"]').click();
      click("#impGo");
      await until(() => !$("#importDlg").open);
      await settle();
      check("import, Replace: the backup's date is stored and shown", store().profile.answers.earliestStart === "2027-09-15" && $('[data-k="answers.earliestStart"]').value === "2027-09-15", store().profile.answers.earliestStart);
      el.value = "";
      el.dispatchEvent(new Event("change", { bubbles: true }));
      click("#save");
      await until(() => store().profile?.answers?.earliestStart === "");
      check("cleared and saved: empty again (start-date questions are yours)", store().profile.answers.earliestStart === "");
    },
    // Willing to travel for work (Fixed answers): As required (stored "Maximum", as before) / With some limits / Within
    // the country only / No / blank; saved, exported, imported like the other fixed answers; a blank stays blank.
    async travel() {
      const el = $('[data-k="answers.travel"]');
      const label = el.closest("label");
      check("Willing to travel for work is a select in Fixed answers", !!el && el.tagName === "SELECT" && !!el.closest("#secFixed") && label.firstChild.textContent.trim() === "Willing to travel for work", label.firstChild.textContent);
      check("its choices: blank, As required, With some limits, Within the country only, No", JSON.stringify([...el.options].map((o) => o.text)) === JSON.stringify(["", "As required", "With some limits", "Within the country only", "No"]), JSON.stringify([...el.options].map((o) => o.text)));
      check("an older saved Maximum shows as As required", el.value === "Maximum" && el.selectedOptions[0].text === "As required", el.value);
      el.value = "With some limits";
      el.dispatchEvent(new Event("change", { bubbles: true }));
      check("an edit counts as unsaved", unsavedShown());
      click("#save");
      await until(() => store().profile?.answers?.travel === "With some limits");
      check("Save stores it", store().profile.answers.travel === "With some limits", store().profile.answers.travel);
      let exported = null;
      const orig = URL.createObjectURL;
      URL.createObjectURL = (b) => { b.text().then((t) => (exported = t)); return orig.call(URL, b); };
      click("#export");
      await until(() => exported);
      URL.createObjectURL = orig;
      check("the backup export holds it", JSON.parse(exported || "{}").profile?.answers?.travel === "With some limits");
      const BK = { profile: { firstName: "Test", answers: { travel: "Within the country only" } }, settings: {}, learned: [] };
      await chooseBackup(BK);
      click("#impGo");
      await until(() => !$("#importDlg").open);
      await settle();
      check("import, only empty fields: yours is kept", store().profile.answers.travel === "With some limits" && el.value === "With some limits", store().profile.answers.travel);
      await chooseBackup(BK);
      $('input[name="impMode"][value="replace"]').click();
      click("#impGo");
      await until(() => !$("#importDlg").open);
      await settle();
      check("import, Replace: the backup's choice is stored and shown", store().profile.answers.travel === "Within the country only" && $('[data-k="answers.travel"]').value === "Within the country only", store().profile.answers.travel);
      const sel = $('[data-k="answers.travel"]');
      sel.value = "";
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      click("#save");
      await until(() => store().profile?.answers?.travel === "");
      check("blank and saved: stored blank (travel questions are yours)", store().profile.answers.travel === "");
      await load();
      await settle();
      check("still blank after the page loads it again (no default pushed back)", $('[data-k="answers.travel"]').value === "" && store().profile.answers.travel === "", $('[data-k="answers.travel"]').value);
    },
    // Referred by an employee (Fixed answers): No (the default, also for a profile saved before it existed) / Yes / Leave
    // for me; saved, exported, imported like the others. A backup's Yes fills the untouched No; "Leave for me" is a value
    // of its own, never turned into No by an import that only fills empty fields.
    async referred() {
      const K = "answers.referredByEmployee";
      const el = $(`[data-k="${K}"]`);
      const label = el?.closest("label");
      const stored = () => store().profile?.answers?.referredByEmployee;
      const set = async (v) => {
        const e = $(`[data-k="${K}"]`);
        e.value = v;
        e.dispatchEvent(new Event("change", { bubbles: true }));
        click("#save");
        await until(() => stored() === v);
      };
      const imp = async (v, replace) => {
        await chooseBackup({ profile: { firstName: "Test", answers: { referredByEmployee: v } }, settings: {}, learned: [] });
        if (replace) $('input[name="impMode"][value="replace"]').click();
        click("#impGo");
        await until(() => !$("#importDlg").open);
        await settle();
      };
      check("Referred by an employee is a select in Fixed answers", !!el && el.tagName === "SELECT" && !!el.closest("#secFixed") && label.firstChild.textContent.trim() === "Referred by an employee");
      check("its choices: No, Yes, Leave for me", JSON.stringify([...el.options].map((o) => o.text)) === JSON.stringify(["No", "Yes", "Leave for me"]));
      check("a profile saved before it existed shows No", stored() === undefined && el.value === "No", `${stored()} / ${el.value}`);
      el.value = "Leave for me";
      el.dispatchEvent(new Event("change", { bubbles: true }));
      check("an edit counts as unsaved", unsavedShown());
      await set("Leave for me");
      check("Save stores it", stored() === "Leave for me", stored());
      await load();
      await settle();
      check("still Leave for me after the page loads it again", $(`[data-k="${K}"]`).value === "Leave for me");
      let exported = null;
      const orig = URL.createObjectURL;
      URL.createObjectURL = (b) => { b.text().then((t) => (exported = t)); return orig.call(URL, b); };
      click("#export");
      await until(() => exported);
      URL.createObjectURL = orig;
      check("the backup export holds it", JSON.parse(exported || "{}").profile?.answers?.referredByEmployee === "Leave for me");
      await imp("No");
      check("import, only empty fields: Leave for me is kept", stored() === "Leave for me", stored());
      await imp("No", true);
      check("import, Replace: the backup's No is stored and shown", stored() === "No" && $(`[data-k="${K}"]`).value === "No", stored());
      await imp("Yes");
      check("import, only empty fields: a backup's Yes fills the default No", stored() === "Yes" && $(`[data-k="${K}"]`).value === "Yes", stored());
      await imp("Leave for me");
      check("import, only empty fields: your Yes is kept", stored() === "Yes", stored());
    },
    // Professional summary (My Information): a textarea, empty by default; saved, exported, imported (only empty fills an
    // empty one and keeps yours; Replace takes the backup's) like the other profile fields; filled into Summary / About
    // you boxes on forms (blank = drafted there).
    async summary() {
      const el = $('[data-k="professionalSummary"]');
      const label = el?.closest("label");
      check("Professional summary is a textarea in My Information, after Other website", !!el && el.tagName === "TEXTAREA" && !!el.closest("#secInfo") && label.firstChild.textContent.trim() === "Professional summary" && label.previousElementSibling === $('[data-k="website"]').closest("label"), label?.firstChild?.textContent);
      check("its help text", label.querySelector(".help")?.textContent === "Filled into Summary / About you boxes. Blank = a draft from your resume to review.", label.querySelector(".help")?.textContent);
      check("no browser autofill on it", el.getAttribute("autocomplete") === "off");
      check("empty by default (no value stored)", el.value === "" && !store().profile.professionalSummary);
      const BK = { profile: { firstName: "Test", professionalSummary: "Backup summary. Second sentence." }, settings: {}, learned: [] };
      await chooseBackup(BK);
      click("#impGo");
      await until(() => !$("#importDlg").open);
      await settle();
      check("import, only empty fields: an empty one is filled from the backup", store().profile.professionalSummary === "Backup summary. Second sentence." && $('[data-k="professionalSummary"]').value === "Backup summary. Second sentence.", store().profile.professionalSummary);
      const box = $('[data-k="professionalSummary"]');
      box.value = "Computer engineering student who builds data tools.\nLooking for a data role.";
      box.dispatchEvent(new Event("input", { bubbles: true }));
      check("an edit counts as unsaved", unsavedShown());
      click("#save");
      await until(() => store().profile?.professionalSummary?.startsWith("Computer"));
      check("Save stores it (line breaks kept)", store().profile.professionalSummary === "Computer engineering student who builds data tools.\nLooking for a data role.", JSON.stringify(store().profile.professionalSummary));
      let exported = null;
      const orig = URL.createObjectURL;
      URL.createObjectURL = (b) => { b.text().then((t) => (exported = t)); return orig.call(URL, b); };
      click("#export");
      await until(() => exported);
      URL.createObjectURL = orig;
      check("the backup export holds it", JSON.parse(exported || "{}").profile?.professionalSummary === "Computer engineering student who builds data tools.\nLooking for a data role.");
      await chooseBackup(BK);
      click("#impGo");
      await until(() => !$("#importDlg").open);
      await settle();
      check("import, only empty fields: yours is kept", store().profile.professionalSummary.startsWith("Computer engineering"), JSON.stringify(store().profile.professionalSummary));
      await chooseBackup(BK);
      $('input[name="impMode"][value="replace"]').click();
      click("#impGo");
      await until(() => !$("#importDlg").open);
      await settle();
      check("import, Replace: the backup's summary is stored and shown", store().profile.professionalSummary === "Backup summary. Second sentence." && $('[data-k="professionalSummary"]').value === "Backup summary. Second sentence.", store().profile.professionalSummary);
      const b2 = $('[data-k="professionalSummary"]');
      b2.value = "";
      b2.dispatchEvent(new Event("input", { bubbles: true }));
      click("#save");
      await until(() => store().profile?.professionalSummary === "");
      check("cleared and saved: empty again (forms draft one)", store().profile.professionalSummary === "");
    },
    // The Applications section (applications.js): the tracker's table, sorted, filtered, edited in place, deleted with Undo.
    async apps() {
      const rows = () => [...document.querySelectorAll("#appTable tr.app")];
      const col = (i) => rows().map((r) => r.children[i].textContent);
      const names = () => col(0).join(", ");
      const row = (co) => rows().find((r) => r.children[0].textContent === co);
      const entry = (co) => store().applications.find((x) => x.company === co);
      const head = (key) => $(`#appTable th button[data-key="${key}"]`);
      const pickIn = (el, v) => { el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); };
      await until(() => rows().length === 5);
      check("one row per application, newest fill first", names() === "Fernhollow, Brambleton, Thornfield, Kestrel Labs, Steadfast", names());
      check("the columns", [...document.querySelectorAll("#appTable th")].map((h) => h.textContent.replace(/ [\u25B2\u25BC]/, "")).join() === "Company,Role,Portal,Filled,Submitted,Status,Link,Actions");
      const r = row("Thornfield");
      check("a row: role, portal, dates, status, link", col(1)[2] === "Data Engineer" && r.children[2].textContent === "Workday" && r.children[3].textContent === "2026-12-10" && r.children[4].textContent === "2026-12-11" && r.querySelector("select").value === "submitted" && r.querySelector("a").href.endsWith("Data-Engineer_R-1001") && r.querySelector("a").rel.includes("noopener") && r.querySelector("a").target === "_blank");
      check("a role that wasn't found says so", row("Steadfast").children[1].textContent === "(not found)");
      check("listed in the section navigation, one entry", [...document.querySelectorAll('#sideNav a[href="#secApps"]')].length === 1 && $('#sideNav a[href="#secApps"]').textContent.trim() === "Applications");
      // Sorting: every column, both directions, blanks last.
      head("company").click();
      check("sort by company", names() === "Brambleton, Fernhollow, Kestrel Labs, Steadfast, Thornfield" && head("company").closest("th").getAttribute("aria-sort") === "ascending", names());
      head("company").click();
      check("again: the other way", names() === "Thornfield, Steadfast, Kestrel Labs, Fernhollow, Brambleton" && head("company").closest("th").getAttribute("aria-sort") === "descending", names());
      head("role").click();
      check("sort by role, the blank one last", names() === "Brambleton, Thornfield, Kestrel Labs, Fernhollow, Steadfast", names());
      head("role").click();
      check("the blank one last the other way too", names() === "Fernhollow, Kestrel Labs, Thornfield, Brambleton, Steadfast", names());
      head("portal").click();
      check("sort by portal", col(2).join() === "Ashby,Greenhouse,iCIMS,Workable,Workday", col(2).join());
      head("submittedAt").click();
      check("sort by date submitted: newest first, not submitted last", names() === "Fernhollow, Thornfield, Kestrel Labs, Steadfast, Brambleton", names());
      head("status").click();
      check("sort by status, in its own order", rows().map((x) => x.querySelector("select").value).join() === "filled,submitted,interviewing,rejected,offer");
      head("url").click();
      check("sort by link", rows().map((x) => x.querySelector("a").host).join() === "apply.workable.com,careers-steadfast.icims.com,job-boards.greenhouse.io,jobs.ashbyhq.com,thornfield.wd5.myworkdayjobs.com");
      head("filledAt").click();
      check("sort by date filled", names() === "Fernhollow, Brambleton, Thornfield, Kestrel Labs, Steadfast", names());
      // Filter and search, together.
      pickIn($("#appFilter"), "interviewing");
      check("filter by status", names() === "Kestrel Labs" && $("#appCount").textContent === "1 of 5 applications", $("#appCount").textContent);
      pickIn($("#appFilter"), "");
      pickIn($("#appSearch"), "engineer DATA");
      check("search: every word, any case", names() === "Thornfield", names());
      pickIn($("#appSearch"), "phone screen");
      check("search looks in the notes", names() === "Kestrel Labs", names());
      pickIn($("#appFilter"), "offer");
      check("filter and search together; nothing matches says so", !rows().length && /No application matches/.test($("#appTable").textContent));
      pickIn($("#appFilter"), "");
      pickIn($("#appSearch"), "");
      // Editing in place, saved at once, outside the page's own Save.
      pickIn(row("Brambleton").querySelector("select"), "submitted");
      await until(() => entry("Brambleton").status === "submitted");
      await settle();
      check("status changed in the table is saved, with today's submitted date", entry("Brambleton").status === "submitted" && new Date(entry("Brambleton").submittedAt).toDateString() === new Date().toDateString() && row("Brambleton").children[4].textContent !== "");
      check("the keyboard focus would stay on the row's control", !!row("Brambleton").querySelector('select[data-act="status"]'));
      pickIn(row("Kestrel Labs").querySelector("select"), "offer");
      await until(() => entry("Kestrel Labs").status === "offer");
      check("a later status keeps the submitted date", entry("Kestrel Labs").submittedAt.startsWith("2026-12-02"));
      // Notes: collapsed; a small button per row opens the box under it.
      const btn = (co) => row(co).querySelector(".app-note");
      const noteRow = (co) => document.getElementById(btn(co).getAttribute("aria-controls"));
      const boxOf = (co) => noteRow(co).querySelector("textarea");
      const preview = (co) => { const x = row(co).nextElementSibling; return x.className === "app-preview" ? x.children[1].textContent : ""; };
      const openRows = () => [...document.querySelectorAll("#appTable .app-notes")].filter((x) => !x.hidden).length;
      const esc = (el) => el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      check("notes collapsed by default: no box shown", openRows() === 0 && rows().every((x) => x.querySelector(".app-note").getAttribute("aria-expanded") === "false"));
      check("a real button in the row's actions, controlling its own box", rows().every((x) => { const b = x.querySelector(".app-acts > button.app-note"); return b?.type === "button" && b.nextElementSibling.className === "app-del" && document.getElementById(b.getAttribute("aria-controls"))?.querySelector("textarea")?.dataset.key === x.dataset.key; }));
      check("no note: + Note, no dot, no preview", btn("Thornfield").firstChild.textContent === "+ Note" && !btn("Thornfield").querySelector(".dot") && !preview("Thornfield"));
      check("a note: Note with a dot, and its preview", btn("Kestrel Labs").firstChild.textContent === "Note" && !!btn("Kestrel Labs").querySelector(".dot") && preview("Kestrel Labs") === "Phone screen Tuesday; ask about the team", preview("Kestrel Labs"));
      btn("Thornfield").click();
      check("the button opens the box under its row, the cursor in it", openRows() === 1 && !noteRow("Thornfield").hidden && btn("Thornfield").getAttribute("aria-expanded") === "true" && document.activeElement === boxOf("Thornfield"));
      const typeNote = (co, v) => { const t = boxOf(co); t.value = v; t.dispatchEvent(new Event("input", { bubbles: true })); };
      typeNote("Thornfield", "Referred by nobody\nSecond line");
      await until(() => entry("Thornfield").notes);
      check("the button says Note with its dot as soon as there is text", btn("Thornfield").firstChild.textContent === "Note" && !!btn("Thornfield").querySelector(".dot"));
      check("autosaved while the box stays open with the cursor in it", !noteRow("Thornfield").hidden && document.activeElement === boxOf("Thornfield") && boxOf("Thornfield").value === "Referred by nobody\nSecond line");
      btn("Kestrel Labs").click();
      check("opening another closes the first, whose preview is on one line", openRows() === 1 && !noteRow("Kestrel Labs").hidden && document.activeElement === boxOf("Kestrel Labs") && preview("Thornfield") === "Referred by nobody Second line", preview("Thornfield"));
      btn("Kestrel Labs").click();
      check("clicking again closes it, the focus on the button", openRows() === 0 && document.activeElement === btn("Kestrel Labs") && btn("Kestrel Labs").getAttribute("aria-expanded") === "false");
      const long = "Recruiter said the team is hiring two engineers this winter, so follow up in January";
      btn("Brambleton").click();
      typeNote("Brambleton", long);
      esc(boxOf("Brambleton"));
      check("Esc closes it, the focus on the button", openRows() === 0 && document.activeElement === btn("Brambleton"));
      check("a long note's preview: at most 60 characters, with an ellipsis", preview("Brambleton").length <= 60 && preview("Brambleton").endsWith("\u2026") && long.startsWith(preview("Brambleton").slice(0, -1)) && preview("Brambleton").length > 50, preview("Brambleton"));
      await until(() => entry("Brambleton").notes);
      await settle();
      check("Esc right after typing still saves", entry("Brambleton").notes === long && document.activeElement === btn("Brambleton"));
      btn("Brambleton").click();
      typeNote("Brambleton", "");
      esc(btn("Brambleton"));
      await until(() => !entry("Brambleton").notes);
      await settle();
      check("Esc on the button closes too; an emptied note is + Note again", openRows() === 0 && !entry("Brambleton").notes && btn("Brambleton").firstChild.textContent === "+ Note" && !preview("Brambleton"));
      // Pressing a button while typing: the table isn't redrawn between the press and the click.
      btn("Brambleton").click();
      typeNote("Brambleton", "Typed, then pressed");
      const pressed = btn("Brambleton");
      pressed.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      boxOf("Brambleton").dispatchEvent(new Event("change", { bubbles: true }));
      pressed.focus();
      await until(() => entry("Brambleton").notes);
      await settle();
      check("a press while typing keeps its button", pressed.isConnected);
      pressed.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
      pressed.click();
      await settle();
      check("and its click closes the box", openRows() === 0 && preview("Brambleton") === "Typed, then pressed");
      check("notes are saved (line breaks too)", entry("Thornfield").notes === "Referred by nobody\nSecond line", JSON.stringify(entry("Thornfield").notes));
      check("none of this marks the page unsaved", !unsavedShown());
      // A fill in another tab.
      const L = structuredClone(store().applications);
      L.push({ company: "Nimbus", role: "Analyst", portal: "Lever", url: "https://jobs.lever.co/nimbus/0a1b2c3d-1111-4222-8333-444455557777", filledAt: "2026-12-18T15:00:00.000Z", lastFilledAt: "2026-12-18T15:00:00.000Z", submittedAt: "", status: "filled", notes: "" });
      await chrome.storage.local.set({ applications: L });
      await until(() => rows().length === 6);
      check("an application filled in another tab shows up", names().startsWith("Nimbus"), names());
      // Delete, Undo, Restore, Delete all.
      const was = JSON.stringify(entry("Thornfield"));
      row("Thornfield").querySelector(".app-del").click();
      await until(() => !entry("Thornfield"));
      await settle();
      check("Delete moves it to Recently deleted and offers Undo", !row("Thornfield") && store().applicationsDeleted.length === 1 && $("#undo").style.display === "flex" && $("#undoText").textContent === "Application deleted." && !$("#appDeletedBox").hidden);
      click("#undoBtn");
      await until(() => !!entry("Thornfield"));
      await settle();
      check("Undo puts it back as it was", JSON.stringify(entry("Thornfield")) === was && !store().applicationsDeleted.length && $("#appDeletedBox").hidden && store().learned.length === 1);
      row("Steadfast").querySelector(".app-del").click();
      await until(() => !entry("Steadfast"));
      await settle();
      $("#appDeleted .restore").click();
      await until(() => !!entry("Steadfast"));
      check("Restore from Recently deleted", entry("Steadfast").status === "rejected" && !entry("Steadfast").deletedAt);
      const asked = [];
      window.confirm = (t) => (asked.push(t), false);
      click("#appDeleteAll");
      await settle();
      check("Delete all asks first; No keeps everything", asked.length === 1 && /^Delete all 6 applications\?/.test(asked[0]) && store().applications.length === 6, asked[0]);
      window.confirm = () => true;
      click("#appDeleteAll");
      await until(() => !store().applications.length);
      await settle();
      check("Delete all: all in Recently deleted, the table says none", store().applicationsDeleted.length === 6 && /None yet/.test($("#appTable").textContent) && $("#undoText").textContent === "6 applications deleted.");
      $("#appDeleted .purge").click();
      await until(() => store().applicationsDeleted.length === 5);
      click("#undoBtn");
      await until(() => store().applications.length === 6);
      check("Undo after Delete all brings all six back", store().applications.length === 6 && !store().applicationsDeleted.length);
    },
    // CSV: the exported file (BOM, quoting, formula cells), reading it back, a merge shown before anything is written.
    async "apps-csv"() {
      const orig = URL.createObjectURL;
      let blob = null;
      URL.createObjectURL = (b) => { blob = b; return orig.call(URL, b); };
      const L = structuredClone(store().applications);
      L.find((x) => x.company === "Brambleton").notes = '=HYPERLINK("http://x.example","a")\nsecond, "quoted" line';
      L.find((x) => x.company === "Thornfield").role = "+Data Engineer";
      L.find((x) => x.company === "Fernhollow").company = "@Fernhollow";
      L.find((x) => x.company === "Steadfast").role = "-Analyst";
      const gh = L.find((x) => x.company === "Brambleton");
      gh.url += "?gh_src=abc&utm_source=x"; // (a list restored from elsewhere)
      await chrome.storage.local.set({ applications: L });
      await until(() => /@Fernhollow/.test($("#appTable").textContent));
      click("#appCsvOut");
      await until(() => !!blob);
      const raw = new Uint8Array(await blob.arrayBuffer());
      const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(raw);
      check("downloads a .csv", window.__downloads.at(-1) === "application-autofill-applications.csv", window.__downloads.join());
      check("starts with the UTF-8 BOM, then the header", raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf && text.slice(1).startsWith("Company,Role,Job URL,Portal,Date filled,Date submitted,Status,Notes\r\n"), JSON.stringify(text.slice(0, 90)));
      check("cells starting with = + - @ get an apostrophe", text.includes("\"'=HYPERLINK(") && text.includes("'+Data Engineer,") && text.includes("'@Fernhollow,") && text.includes("'-Analyst,"));
      check("a comma, quotes and a line break stay in one quoted cell", text.includes(`"'=HYPERLINK(""http://x.example"",""a"")\nsecond, ""quoted"" line"\r\n`));
      check("Job URL is the normalized address, without tracking params", text.includes(",https://job-boards.greenhouse.io/brambleton/jobs/4100001,Greenhouse,") && !/gh_src|utm_/.test(text));
      const choose = async (t) => {
        const dt = new DataTransfer();
        dt.items.add(new File([t], "applications.csv", { type: "text/csv" }));
        $("#appCsvIn").files = dt.files;
        $("#appCsvIn").dispatchEvent(new Event("change", { bubbles: true }));
        await until(() => $("#csvDlg").open || $("#appStatus").classList.contains("err"));
      };
      const before = JSON.stringify(store().applications);
      await choose(text);
      check("the same file again: nothing to add or update, Import disabled", $("#csvCounts").textContent === "0 will be added, 0 updated, 5 already the same." && $("#csvGo").disabled, $("#csvCounts").textContent);
      click("#csvCancel");
      await settle();
      await choose("\uFEFFCompany,Role,Portal,Job URL,Date filled,Date last filled,Date submitted,Status,Notes\r\nBrambleton,Backend Engineer,Greenhouse,https://job-boards.greenhouse.io/brambleton/jobs/4100001,2026-12-14,2026-12-20,,filled,\r\n");
      check("a file exported before the column change is read, its last-filled date too", $("#csvList li")?.textContent === "Update: Brambleton / Backend Engineer (date last filled)", $("#csvList").textContent);
      click("#csvCancel");
      await settle();
      const merge = [
        "Company,Role,Job URL,Status,Notes,Date submitted",
        "Brambleton,Backend Engineer,https://boards.greenhouse.io/embed/job_app?for=brambleton&token=4100001&gh_src=x,interviewing,,",
        "Nimbus,Analyst,jobs.lever.co/nimbus/0a1b2c3d-1111-4222-8333-444455557777/apply?lever-source=x,submitted,'=1+1,12/15/2026",
        "Nimbus,Analyst,https://jobs.lever.co/nimbus/0a1b2c3d-1111-4222-8333-444455557777,,,",
        ",,,,only a note,",
      ].join("\r\n");
      await choose(merge);
      const items = [...document.querySelectorAll("#csvList li")].map((x) => x.textContent);
      check("the preview says how many are added / updated, and which", $("#csvCounts").textContent === "1 will be added, 1 updated, 0 already the same, 1 skipped." && items[0] === "Add: Nimbus / Analyst" && items[1] === "Update: Brambleton / Backend Engineer (status)" && /^Skipped, line 5/.test(items[2]), `${$("#csvCounts").textContent} ${items.join(" | ")}`);
      check("nothing is written before Import", JSON.stringify(store().applications) === before);
      click("#csvCancel");
      await settle();
      check("Cancel writes nothing", !$("#csvDlg").open && JSON.stringify(store().applications) === before);
      await choose(merge);
      click("#csvGo");
      await until(() => store().applications.length === 6);
      await settle();
      const b = store().applications.filter((x) => x.company === "Brambleton");
      const n = store().applications.filter((x) => x.company === "Nimbus");
      check("merged by job, never twice; an empty cell clears nothing", b.length === 1 && b[0].status === "interviewing" && b[0].notes.startsWith("=HYPERLINK(") && b[0].url === "https://job-boards.greenhouse.io/brambleton/jobs/4100001");
      check("added once, with its date, its address cleaned, the apostrophe taken off", n.length === 1 && n[0].status === "submitted" && n[0].notes === "=1+1" && /^2026-12-15/.test(n[0].submittedAt) && n[0].url === "https://jobs.lever.co/nimbus/0a1b2c3d-1111-4222-8333-444455557777", JSON.stringify(n));
      check("a summary", $("#appStatus").textContent === "Imported: 1 added, 1 updated.", $("#appStatus").textContent);
      const now = JSON.stringify(store().applications);
      await choose("name,age\r\nTest,20\r\n");
      check("another kind of file: a message, no dialog, nothing written", !$("#csvDlg").open && /can't be imported/.test($("#appStatus").textContent) && JSON.stringify(store().applications) === now, $("#appStatus").textContent);
    },
    // The Backup holds the applications: exported, everything deleted, imported again; then a merge with yours.
    async "apps-backup"() {
      const orig = URL.createObjectURL;
      let exported = null;
      URL.createObjectURL = (b) => { b.text().then((t) => (exported = t)); return orig.call(URL, b); };
      const flat = (list) => JSON.stringify(list.map((x) => Object.keys(x).sort().map((k) => [k, x[k]])));
      const mine = JSON.stringify(store().applications);
      click("#export");
      await until(() => !!exported);
      const file = JSON.parse(exported);
      check("Export JSON includes the applications", JSON.stringify(file.applications) === mine && file.profile.api.key === "");
      await chrome.storage.local.set({ applications: [], applicationsDeleted: [] });
      await until(() => /None yet/.test($("#appTable").textContent));
      await chooseBackup(file);
      check("the import dialog lists them", $("#impApps").checked && $("#impAppsCount").textContent === "5", $("#impAppsCount").textContent);
      click("#impGo");
      await until(() => !$("#importDlg").open);
      await settle();
      check("round trip: the same five, every field", flat(store().applications) === flat(JSON.parse(mine)), JSON.stringify(store().applications).slice(0, 200));
      check("the summary says so", /added 5 applications/i.test($("#importStatus").textContent), $("#importStatus").textContent);
      check("the table shows them", document.querySelectorAll("#appTable tr.app").length === 5);
      // Yours changed meanwhile: a status, one deleted; the backup's copy of each must not win or come back.
      const L = store().applications.map((x) => (x.company === "Thornfield" ? { ...x, status: "offer", notes: "" } : x.company === "Kestrel Labs" ? { ...x, notes: "" } : x)).filter((x) => x.company !== "Steadfast");
      await chrome.storage.local.set({ applications: L, applicationsDeleted: [{ ...file.applications.find((x) => x.company === "Steadfast"), deletedAt: Date.now(), reason: "deleted by you" }] });
      await settle();
      await chooseBackup({ applications: [...file.applications, { company: "Nimbus", role: "Analyst", url: "https://jobs.lever.co/nimbus/0a1b2c3d-1111-4222-8333-444455557777?ref=x", filledAt: "2026-12-01T00:00:00.000Z", status: "submitted" }, { company: "Bad", role: "Link", url: "javascript:alert(1)" }, "junk"] });
      check("a backup with only applications opens too", $("#importDlg").open && $("#impApps").checked && !$("#impProfile").checked);
      click("#impGo");
      await until(() => !$("#importDlg").open);
      await settle();
      const by = (co) => store().applications.filter((x) => x.company === co);
      check("yours win, blanks are filled, no duplicates, a deleted one stays deleted", by("Thornfield").length === 1 && by("Thornfield")[0].status === "offer" && by("Kestrel Labs")[0].notes.startsWith("Phone screen") && !by("Steadfast").length && by("Nimbus").length === 1 && by("Nimbus")[0].portal === "Lever" && store().applications.length === 6, store().applications.map((x) => x.company).join());
      check("an address that isn't a web page is dropped, never a link", by("Bad")[0].url === "" && !document.querySelector('#appTable a[href^="javascript"]'));
      check("summary", $("#importStatus").textContent === "Added 2 applications, updated 1 application, skipped 3 duplicates, skipped 1 in your Recently deleted.", $("#importStatus").textContent);
      await chooseBackup(file);
      $("#impApps").click();
      const now = JSON.stringify(store().applications);
      click("#impGo");
      await until(() => !$("#importDlg").open);
      await settle();
      check("unticked: untouched", JSON.stringify(store().applications) === now);
      click("#clearAll");
      click("#clearConfirm");
      await until(() => !store().profile?.email);
      check("Clear fields keeps the applications (and its text says so)", JSON.stringify(store().applications) === now && /applications list stays/.test($("#clearDesc").textContent));
    },
    async "apps-empty"() {
      check("nothing tracked yet: says so, nothing to export or delete", /None yet\. Filling an application adds it here\./.test($("#appTable").textContent) && $("#appCsvOut").disabled && $("#appDeleteAll").disabled && $("#appDeletedBox").hidden && $("#appCount").textContent === "0 applications");
      check("nothing written by just looking", !("applications" in store()));
      await chooseBackup(BACKUP);
      check("a backup without applications: the row is off", $("#impApps").disabled && !$("#impApps").checked && $("#impAppsCount").textContent === "none");
      click("#impCancel");
    },
    // The same table in a 700 px window.
    async "apps-narrow"() {
      await until(() => document.querySelectorAll("#appTable tr.app").length === 6);
      appLayout();
      const wrap = $(".app-scroll");
      check("the page itself doesn't scroll sideways", document.documentElement.scrollWidth <= innerWidth, `${document.documentElement.scrollWidth}`);
      check("the table fits its section, no sideways scrolling", wrap.scrollWidth <= wrap.clientWidth, `${wrap.scrollWidth} in ${wrap.clientWidth}`);
    },
    // In real time at 1280 px (the real navigator.locks): the layout, and the screenshot with --shots.
    async "apps-view"() {
      await until(() => document.querySelectorAll("#appTable tr.app").length === 6);
      appLayout();
      const box = $("#secApps").getBoundingClientRect();
      const wrap = $(".app-scroll");
      check("the table fits its section, no sideways scrolling", wrap.scrollWidth <= wrap.clientWidth && document.documentElement.scrollWidth <= innerWidth, `${wrap.scrollWidth} in ${wrap.clientWidth}`);
      check("dates on one line", [...document.querySelectorAll("#appTable time")].every((t) => t.getClientRects().length === 1));
      check("no notes box shown", [...document.querySelectorAll("#appTable textarea")].every((t) => !t.getClientRects().length));
      const pv = $("#appTable .app-preview div");
      check("the preview starts under the role and fits on one line", Math.abs(pv.getBoundingClientRect().left - $("#appTable .app").children[1].getBoundingClientRect().left - 4) < 1 && pv.scrollWidth <= pv.clientWidth && pv.getBoundingClientRect().height < 30);
      const sel = [...document.querySelectorAll('#appTable select[data-act="status"]')][1];
      const key = sel.dataset.key;
      sel.focus();
      sel.value = "rejected";
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      await until(() => store().applications.some((x) => x.company === "Brambleton" && x.status === "rejected"));
      await settle();
      check("the redrawn table keeps the focus on the same control", document.activeElement?.dataset?.act === "status" && document.activeElement.dataset.key === key);
      document.activeElement.value = "filled";
      document.activeElement.dispatchEvent(new Event("change", { bubbles: true }));
      await until(() => store().applications.some((x) => x.company === "Brambleton" && x.status === "filled" && !x.submittedAt));
      check("back to filled clears the submitted date", store().applications.some((x) => x.company === "Brambleton" && x.status === "filled" && !x.submittedAt));
      // Left open for the screenshot.
      [...document.querySelectorAll("#appTable tr.app")].find((x) => x.children[0].textContent === "Thornfield").querySelector(".app-note").click();
      const open = document.activeElement;
      open.value = "Referral from a former classmate.\nAsk about the on-call rotation.";
      open.dispatchEvent(new Event("input", { bubbles: true }));
      await until(() => store().applications.some((x) => x.company === "Thornfield" && x.notes));
      await settle();
      check("the open box fits the section, and stays open after the save", open.isConnected && open.getClientRects().length > 0 && open.getBoundingClientRect().right <= box.right && wrap.scrollWidth <= wrap.clientWidth, `${open.isConnected} ${wrap.scrollWidth} in ${wrap.clientWidth}`);
      document.activeElement.blur();
    },
    // Section navigation (optionsnav.js) at 1280 px: built from the headings, a sticky sidebar clear of the page and the
    // bottom bar, a click scrolls to the heading and sets the hash, the active entry follows scrolling, the Pending review
    // count, and a reload lands on the hash.
    async nav() {
      const nav = $("#sideNav"), bar = $(".bar"), main = $("main");
      const link = (id) => nav.querySelector(`a[href="#${id}"]`);
      const current = () => nav.querySelector('a[aria-current="location"]')?.getAttribute("href") || "(none)";
      const topOf = (el) => el.getBoundingClientRect().top;
      const phase = sessionStorage.getItem("__aafPhase") || "1";
      if (phase === "2") {
        await until(() => Math.abs(topOf($("#pending-review")) - 16) < 3, 4000);
        check("after a reload the page lands on the hash's section (#pending-review at the top)", location.hash === "#pending-review" && Math.abs(topOf($("#pending-review")) - 16) < 3, `${location.hash}, top ${Math.round(topOf($("#pending-review")))}`);
        check("and its entry is the active one", current() === "#pending-review", current());
        return;
      }
      const expected = [...document.querySelectorAll("main > section")].flatMap((s) => [...s.querySelectorAll(":scope > h2")].map((h, i) => (i ? "  " : "") + [...h.childNodes].filter((n) => !(n.nodeType === 1 && n.classList.contains("tag"))).map((n) => n.textContent).join("").trim()));
      const got = [...nav.querySelectorAll("li")].map((li) => (li.classList.contains("sub") ? "  " : "") + li.querySelector("a").firstChild.textContent);
      check("a nav element with an aria-label", nav.tagName === "NAV" && nav.getAttribute("aria-label") === "Sections");
      check("one entry per section heading, in page order, with the headings' own text (Learned answers' sub-headings nested)", JSON.stringify(got) === JSON.stringify(expected) && got.length >= 15, got.join(" / "));
      check("every entry is a real link to an element on the page (Tab / Enter reach it)", [...nav.querySelectorAll("a")].every((a) => a.getAttribute("href").startsWith("#") && document.getElementById(a.getAttribute("href").slice(1)) && a.tabIndex === 0));
      check("wide window: the sidebar list shows, the dropdown doesn't", getComputedStyle(nav.querySelector("ul")).display !== "none" && getComputedStyle($(".nav-jump")).display === "none");
      check("the sidebar sits left of the page, not over it", nav.getBoundingClientRect().right <= main.getBoundingClientRect().left, `nav right ${Math.round(nav.getBoundingClientRect().right)}, main left ${Math.round(main.getBoundingClientRect().left)}`);
      check("no horizontal scrolling", document.documentElement.scrollWidth <= document.documentElement.clientWidth, `${document.documentElement.scrollWidth} > ${document.documentElement.clientWidth}`);
      check("Pending review shows the pending count, the same number as its heading", $("#pendingCount").textContent === "2" && !$("#pendingCount").hidden && link("pending-review").querySelector(".nav-count")?.textContent === "2", link("pending-review").textContent);
      link("secFixed").click();
      await until(() => location.hash === "#secFixed" && Math.abs(topOf($("#secFixed")) - 16) < 3, 4000);
      check("a click scrolls to the section (16 px from the top) and sets the hash", location.hash === "#secFixed" && Math.abs(topOf($("#secFixed")) - 16) < 3, `${location.hash}, top ${Math.round(topOf($("#secFixed")))}`);
      check("the clicked entry is aria-current, and only it", current() === "#secFixed" && nav.querySelectorAll("[aria-current]").length === 1, current());
      check("focus moves to the section's heading", document.activeElement === $("#secFixed > h2"), document.activeElement?.textContent);
      check("the sidebar stays on screen after scrolling (sticky)", nav.getBoundingClientRect().top <= 0.5 && nav.getBoundingClientRect().bottom > 100, `top ${Math.round(nav.getBoundingClientRect().top)}`);
      scrollTo(0, scrollY + topOf($("#secApi")) - 40);
      await until(() => current() === "#secApi", 3000);
      check("scrolling by hand moves the highlight to the section on screen (IntersectionObserver)", current() === "#secApi", current());
      // Scrolling by hand in small steps (3 px near the line 20% down, as a trackpad does) until a heading is at the top: it is the highlighted one (live: Fixed answers at
      // the top, Skills highlighted), and the next heading further down the window never wins over it.
      const stepTo = async (id, at) => {
        for (let i = 0; i < 400; i++) {
          const d = topOf(document.getElementById(id)) - at;
          if (Math.abs(d) < 1) break;
          scrollBy({ top: Math.sign(d) * Math.min(Math.abs(d) < innerHeight * 0.25 ? 3 : 60, Math.abs(d)), behavior: "instant" });
          await new Promise((r) => requestAnimationFrame(r));
        }
        await wait(250);
      };
      const at = async (id, top) => { await stepTo(id, top); await until(() => current() === "#" + id, 2000); return `${current()} (${id} at ${Math.round(topOf(document.getElementById(id)))})`; };
      let seen = await at("secFixed", 16);
      check("scrolled down by hand to the Fixed answers heading at the top: it is highlighted, not Skills", current() === "#secFixed", seen);
      seen = await at("secFixed", 0);
      check("the same with the heading exactly at the window's top edge", current() === "#secFixed", seen);
      await at("secApi", 16);
      seen = await at("secFixed", 16);
      check("the same when scrolling there from the other side", current() === "#secFixed", seen);
      const wrong = [];
      for (const a of [...nav.querySelectorAll("a")]) {
        const id = a.getAttribute("href").slice(1);
        scrollTo({ top: scrollY + topOf(document.getElementById(id)) - 16, behavior: "instant" });
        await until(() => current() === "#" + id, 2000); // a headless frame can come late
        if (Math.abs(topOf(document.getElementById(id)) - 16) < 2 && scrollY + innerHeight < document.documentElement.scrollHeight - 2 && current() !== "#" + id) wrong.push(`${id} -> ${current()}`);
      }
      check("every section whose heading is at the top is the highlighted one", !wrong.length, wrong.join(", "));
      scrollTo(0, document.documentElement.scrollHeight);
      await until(() => current() === "#backup", 3000);
      const last = nav.querySelector("li:last-child a").getAttribute("href");
      check("at the very bottom the last section is active", current() === last, `${current()} (last ${last})`);
      check("the sidebar never runs under the bottom Save bar", nav.getBoundingClientRect().bottom <= bar.getBoundingClientRect().top + 0.5, `nav bottom ${Math.round(nav.getBoundingClientRect().bottom)}, bar top ${Math.round(bar.getBoundingClientRect().top)}`);
      $("#learnedPending .ok").click();
      await until(() => $("#pendingCount").textContent === "1");
      await wait(100);
      check("approving one: the count follows (1)", link("pending-review").querySelector(".nav-count").textContent === "1" && $("#pendingCount").textContent === "1");
      $("#learnedPending .ok").click();
      await until(() => $("#pendingCount").hidden);
      await wait(100);
      check("nothing pending: no count in the heading or the nav", $("#pendingCount").hidden && link("pending-review").querySelector(".nav-count").hidden);
      link("pending-review").click();
      await until(() => location.hash === "#pending-review", 3000);
      sessionStorage.setItem("__aafPhase", "2");
      return "reload";
    },
    // Under 900 px: a "Jump to section" dropdown at the top instead of the sidebar.
    async "nav-narrow"() {
      const nav = $("#sideNav"), sel = $("#navJump");
      const topOf = (el) => el.getBoundingClientRect().top;
      check("narrow window: the dropdown shows, the sidebar list doesn't", getComputedStyle(nav.querySelector("ul")).display === "none" && getComputedStyle($(".nav-jump")).display !== "none" && $(".nav-jump").textContent.startsWith("Jump to section"));
      check("one option per entry", sel.options.length === nav.querySelectorAll("li").length && [...sel.options].every((o, i) => o.value === nav.querySelectorAll("a")[i].getAttribute("href").slice(1)));
      check("the Pending review option carries the count", [...sel.options].find((o) => o.value === "pending-review")?.textContent.trim() === "Pending review (2)", [...sel.options].find((o) => o.value === "pending-review")?.textContent);
      check("no horizontal scrolling", document.documentElement.scrollWidth <= document.documentElement.clientWidth, `${document.documentElement.scrollWidth} > ${document.documentElement.clientWidth}`);
      sel.value = "secFixed";
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      await until(() => location.hash === "#secFixed" && Math.abs(topOf($("#secFixed")) - 64) < 3, 4000);
      check("picking a section scrolls there and sets the hash", location.hash === "#secFixed" && Math.abs(topOf($("#secFixed")) - 64) < 3, `${location.hash}, top ${Math.round(topOf($("#secFixed")))}`);
      check("the dropdown stays at the top and the heading isn't under it", Math.abs(nav.getBoundingClientRect().top) < 0.5 && topOf($("#secFixed")) >= nav.getBoundingClientRect().bottom, `nav ${Math.round(nav.getBoundingClientRect().top)}-${Math.round(nav.getBoundingClientRect().bottom)}, section ${Math.round(topOf($("#secFixed")))}`);
      check("the dropdown shows the chosen section", sel.value === "secFixed");
      scrollTo(0, scrollY + topOf($("#secApi")) - 80);
      await until(() => sel.value === "secApi", 3000);
      check("scrolling by hand: the dropdown follows the section on screen", sel.value === "secApi", sel.value);
      check("the nav dropdown is outside the form: no Unsaved changes", !unsavedShown());
    },
    async "import-cancel"() {
      const before = JSON.stringify(store());
      await chooseBackup(BACKUP);
      $('input[name="impMode"][value="replace"]').click();
      click("#impCancel");
      await settle();
      check("Cancel changes nothing", !$("#importDlg").open && JSON.stringify(store()) === before);
      const dt = new DataTransfer();
      dt.items.add(new File(["not json"], "notes.txt", { type: "text/plain" }));
      $("#import").files = dt.files;
      $("#import").dispatchEvent(new Event("change", { bubbles: true }));
      await until(() => /isn't a valid backup/.test($("#importStatus").textContent), 3000); // a real file read: no fixed wait
      await settle();
      check("a file that isn't JSON: a message, no dialog, nothing written", /isn't a valid backup/.test($("#importStatus").textContent) && !$("#importDlg").open && JSON.stringify(store()) === before);
      await chooseBackup({ hello: "world" });
      check("JSON that isn't a backup: a message, no dialog", /isn't a backup from this extension/.test($("#importStatus").textContent) && !$("#importDlg").open);
    },
    // run.js --dump <pdf>: only print what pdftext.js makes of that file (no checks).
    async dump() {
      const f = new URLSearchParams(location.search).get("f");
      const text = await globalThis.AAF_PDFTEXT.extract(await bytes(f));
      lines.push(`INFO ${f}:\n${text.replace(/^/gm, "INFO | ")}`);
    },
    async "clear-default"() {
      check("guide not shown before clearing", !guideOpen());
      check("Clear fields is in the bottom bar", !!$(".bar #clearAll") && $(".bar #save").compareDocumentPosition($("#clearAll")) & Node.DOCUMENT_POSITION_FOLLOWING);
      click("#clearAll");
      check("dialog opens (a modal, not window.confirm)", $("#clearDlg").open && $("#clearDlg").matches(":modal"));
      check("dialog text", /Clear your profile\?/.test($("#clearDlg").textContent) && /removes your contact info, work history, education, answers, resume and materials from this browser/.test($("#clearDlg").textContent));
      check("boxes start unticked", !$("#clearKey").checked && !$("#clearLearnedToo").checked);
      check("focus starts on Cancel", document.activeElement === $("#clearCancel"));
      check("Clear fields dialog: checkbox rows laid out the same way", !rowLayout($("#clearDlg")).bad.length);
      click("#clearConfirm");
      await until(() => !$("#clearDlg").open);
      await settle();
      const p = store().profile || {};
      check("profile cleared", !p.firstName && !p.email && !p.experiences && !p.resumeText, JSON.stringify(p));
      check("API key kept", p.api?.key === "sk-ant-test-not-a-real-key", JSON.stringify(p.api));
      check("resume file removed", !("resumeFile" in store()));
      check("learned answers kept", store().learned?.length === 1 && store().learnedDeleted?.length === 1);
      check("settings kept", store().settings?.useAI === true);
      check("fields on the page cleared", val("firstName") === "" && val("email") === "" && val("resumeText") === "");
      check("API key still in its field", val("api.key") === "sk-ant-test-not-a-real-key");
      check("setup starts again at step 1", guideOpen() && title() === "Resume and LinkedIn" && store().onboarding?.step === 0, JSON.stringify(store().onboarding));
    },
    async "clear-ticked"() {
      click("#clearAll");
      $("#clearKey").click();
      $("#clearLearnedToo").click();
      click("#clearConfirm");
      await until(() => !$("#clearDlg").open);
      await settle();
      check("API key removed when ticked", !store().profile?.api?.key && val("api.key") === "", JSON.stringify(store().profile));
      check("model settings kept", store().profile?.api?.model === "claude-haiku-5-5");
      check("learned answers removed when ticked", !("learned" in store()) && !("learnedDeleted" in store()));
      check("Approved list empty on the page", /Nothing yet/.test($("#learned").textContent));
      check("setup starts again", guideOpen());
    },
    async "clear-cancel"() {
      const before = JSON.stringify(store());
      click("#clearAll");
      $("#clearKey").click();
      $("#clearLearnedToo").click();
      click("#clearCancel");
      await settle();
      check("Cancel closes the dialog", !$("#clearDlg").open);
      check("Cancel changes nothing", JSON.stringify(store()) === before);
      check("fields still shown", val("email") === "test@example.com");
      click("#clearAll");
      check("ticks reset when reopened", !$("#clearKey").checked && !$("#clearLearnedToo").checked);
      // Escape closes a <dialog> natively (no handler of ours runs); closing it that way must change nothing either.
      $("#clearDlg").close();
      await settle();
      check("closing it another way (Escape) changes nothing", !$("#clearDlg").open && JSON.stringify(store()) === before);
      check("guide stays closed", !guideOpen());
    },
    async "clear-export"() {
      click("#clearAll");
      click("#clearExport");
      await until(() => window.__downloads.length);
      check("Export backup first downloads the backup", window.__downloads[0] === "application-autofill-backup.json", JSON.stringify(window.__downloads));
      check("dialog stays open after the export", $("#clearDlg").open && /Backup exported/.test($("#clearMsg").textContent));
      check("nothing cleared by the export", store().profile?.email === "test@example.com" && store().resumeFile);
    },
  };

  const report = () => {
    const pre = document.createElement("pre");
    pre.id = "aaf-report";
    pre.textContent = `@@BEGIN\n${lines.join("\n")}\n@@END`;
    document.body.appendChild(pre);
  };
  window.addEventListener("error", (e) => lines.push(`FAIL script error: ${e.message} (${e.filename?.split("/").pop()}:${e.lineno})`));
  window.addEventListener("unhandledrejection", (e) => lines.push(`FAIL unhandled rejection: ${e.reason?.message || e.reason}`));
  (async () => {
    // An older Chrome: the same PDF checks with the newer built-ins deleted before pdf.js loaded (stub.js); run.js then
    // compares both extracted texts with the "pdf" scenario's.
    SCENARIOS["pdf-old"] = async () => {
      const gone = window.__removedBuiltins || [];
      check("newer built-ins removed before pdf.js loaded (toHex, fromBase64, Promise.withResolvers ...)", gone.includes("Uint8Array.prototype.toHex") && gone.includes("Promise.withResolvers"), gone.join(", ") || "none removed");
      lines.push(`INFO removed: ${gone.join(", ")}`);
      await SCENARIOS.pdf();
      check("pdf.js parsed on the page's thread (no Worker started, so the stripped built-ins applied to the worker code too)", window.__workersStarted === 0, `${window.__workersStarted} started`);
    };
    const run = SCENARIOS[window.__scenario];
    try {
      if (!run) throw new Error(`no scenario "${window.__scenario}"`);
      // options.js loaded (optionsReady) and the guide decided (it shows, or the page is idle).
      if (typeof optionsReady === "undefined") {
        lines.push("INFO options.js has no optionsReady (an older Options page); waiting 800 ms instead");
        await wait(800);
      } else await optionsReady;
      await wait(400);
      // A scenario that reloads the page returns "reload": its lines so far are carried over (sessionStorage) and the
      // report is written after the last phase.
      if ((await run()) === "reload") {
        sessionStorage.setItem("__aafLines", JSON.stringify(lines));
        location.reload();
        return;
      }
    } catch (e) {
      lines.push(`FAIL ${e.message || e}`);
    }
    report();
  })();
})();
