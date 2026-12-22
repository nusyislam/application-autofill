// Application Autofill: Gem adapter (jobs.gem.com/<company>/<id>, the application form on the job
// page itself, and Gem forms embedded as iframes from jobs.gem.com; the manifest loads it with
// all_frames).
//
// Built WITHOUT a real Gem posting at hand: nothing here depends on Gem's class names. The form root
// is the element holding the application's own inputs (email, resume, a name field), the job location
// comes from the posting header's "City • City • In office" line, and the rest is shared/form.js's
// label-driven discovery (text, textarea, radios, checkboxes, native selects, react-select comboboxes).
// The log's `fields found: N ..., form root <...>` line is the first thing to check on a real page.

(() => {
  const AAF = globalThis.AAF;
  if (!AAF.once("adapter:gem")) return;
  const { norm, visible } = AAF;

  // Gem's class names carry generated suffixes ("formLayout-43", "form-38", "bodyImportant-47",
  // "fileContainer-102"), so they're matched by PREFIX, never exactly.
  const P = (name) => `[class^="${name}-"], [class*=" ${name}-"]`;
  const LABEL = P("bodyImportant");
  // The form root: Gem's form container / layout ("Ready to apply?" + the questions + Apply), else the
  // <form>, else the smallest ancestor holding every visible application control (not in header / nav /
  // footer, not a site search box). The first real page (jobs.gem.com/nuvix) has no <form> and its Email
  // is a plain type="text" input with no name, so the old email-based lookup found nothing: root <body>,
  // no floating button.
  const appControls = () =>
    [...document.querySelectorAll("input, select, textarea")].filter((el) => {
      const t = (el.type || "").toLowerCase();
      if (["hidden", "submit", "button", "search", "image", "reset"].includes(t)) return false;
      if (el.closest("header, nav, footer, [role=search]")) return false;
      return t === "file" || t === "radio" || t === "checkbox" || visible(el);
    });
  function formRoot() {
    const byClass = [...document.querySelectorAll(`${P("formContainer")}, ${P("formLayout")}`)].find((el) => el.querySelector("input, textarea, select"));
    if (byClass) return byClass;
    const all = appControls();
    if (!all.length) return null;
    const form = all[0].closest("form");
    if (form && all.every((c) => form.contains(c))) return form;
    for (let el = all[0].parentElement; el && el !== document.body; el = el.parentElement) {
      if (all.every((c) => el.contains(c))) return el;
    }
    return document.body;
  }
  // A form page: a root (not the whole body) with at least two questions' controls, so the floating
  // button shows on the job page.
  const hasForm = () => {
    const r = formRoot();
    return !!r && r !== document.body && r.querySelectorAll("input, textarea, select").length >= 2;
  };

  // Resume uploaded: Gem shows the file's name next to an X in a block BESIDE the dropzone (not around
  // the input), so the whole field (the element holding the "Resume" label) is checked, case-insensitive,
  // allowing a shortened name.
  function uploadedCheck(input, name) {
    let field = input.parentElement;
    while (field && field !== document.body && !field.querySelector(LABEL)) field = field.parentElement;
    const text = ((field || input.parentElement).innerText || "").toLowerCase();
    const stem = name.toLowerCase().replace(/\.[a-z0-9]+$/, "").slice(0, 8);
    return text.includes(name.toLowerCase()) || (!!stem && text.includes(stem));
  }

  // Gem has no education block; school / degree / major / GPA questions are custom questions.
  const isEduField = (f) => f.type !== "file" && (AAF.EDU_LABEL.test(f.nl) || !!globalThis.AAF_LEARN_RULES?.eduFixedLabel(f.label));

  // ----------------------------------------------------------- job posting
  // The posting header, outside the form (real markup: tests/fixtures/gem-header-raw.html, git-ignored):
  // div.jobPostingHeader-NNN (the title), then div.attributesContainer-NNN with one item per attribute, each an icon <i>
  // and a label (div.iconLabel-NNN > span, or div.labelText-NNN): "New York, NY - FiDi", "Engineering", "In office",
  // "Full-time". Larkmoor: there was no h1 and no "•" line, so nothing was read here and the shared fallback took the
  // page's JSON-LD, "USA" ("job location "USA"; not in your office locations"). The location is every item that looks
  // like a place (a comma, as in "City, ST", or a place name the shared matcher knows); workplace / employment /
  // department words never are. A neighborhood after " - " is set aside for matching ("New York, NY - FiDi" ->
  // "New York, NY"), the full text logged. Several locations (several items, or one item listing them) are kept as a
  // "; " list, which the office rule matches one by one. The older guess, a "•"-separated line under an h1, is kept as a
  // fallback. Description: the longest text block outside the form. JSON-LD on the page is the shared fallback
  // (shared/job.js), which logs when it disagrees.
  const NOT_PLACE = /^(in office|on ?site|hybrid|remote|full ?time|part ?time|contract|contractor|intern(ship)?|temporary|permanent|\d+\+? (years?|yrs?)|engineering|product|design|sales|marketing|operations|\$.*)$/;
  const looksPlace = (t) => {
    const n = norm(t);
    if (!n || n.length > 80 || NOT_PLACE.test(n)) return false;
    if (/,/.test(t)) return true;
    return (AAF.placeKeys?.(t) || []).some((k) => k && k !== n) || /^(new york|nyc|san francisco|sf|bay area|london|boston|chicago|seattle|austin|los angeles|washington dc|toronto|remote)\b/.test(n);
  };
  const noHood = (t) => t.replace(/\s+[-–—]\s+[^,;]+$/, "").trim();
  function headerLocations(root, outside) {
    const head = [...document.querySelectorAll(P("jobPostingHeader"))].find(outside);
    let box = [...document.querySelectorAll(P("attributesContainer"))].find(outside);
    if (!box && head) box = head.nextElementSibling;
    if (!box) return null;
    const items = [...box.children];
    const texts = items.map((it) => (it.querySelector(P("iconLabel")) || it.querySelector(P("labelText")) || it).innerText || it.textContent || "")
      .map((t) => t.trim()).filter(Boolean);
    const full = texts.flatMap((t) => t.split(/\s*(?:;|\||•|\n)\s*/)).filter(looksPlace);
    if (!full.length) {
      dbg(`job header: attributes [${texts.join(" | ")}], none looks like a place`);
      return null;
    }
    const locs = full.map(noHood);
    dbg(`job header: location ${full.map((t) => JSON.stringify(t)).join(", ")}` + (locs.join() !== full.join() ? ` -> ${locs.map((t) => JSON.stringify(t)).join(", ")} (neighborhood set aside for matching)` : ""));
    return locs.join("; ");
  }
  function jobInfo() {
    const root = formRoot();
    const outside = (el) => !root || !root.contains(el);
    let location = headerLocations(root, outside) || "";
    const h1 = [...document.querySelectorAll("h1")].find((h) => outside(h) && visible(h));
    if (!location && h1) {
      const scope = h1.closest("header, section, div") || document.body;
      for (const el of scope.querySelectorAll("p, span, div, li")) {
        if (!outside(el) || el.children.length > 3) continue;
        const t = (el.innerText || "").trim();
        if (!t.includes("•") || t.length > 200) continue;
        const places = t.split("•").map((x) => x.trim()).filter(Boolean).filter((x) => !NOT_PLACE.test(norm(x)));
        if (places.length) {
          location = places.join("; ");
          break;
        }
      }
    }
    const blocks = [...document.querySelectorAll("article, main section, [class*='description' i], [class*='content' i], [class^='typography-']")].filter(outside);
    const description = blocks.map((b) => (b.innerText || "").trim()).sort((a, b) => b.length - a.length)[0] || "";
    return { location, description: description.slice(0, 12000) };
  }

  // ----------------------------------------------------------- Gem's own dropdowns
  // Notional's self-ID (Gender, Race, Veteran status), and maybe other questions: a <button type="button"> showing
  // "Please select" (or the choice) in a div.input-NNN whose label is the bodyImportant div beside it. The options
  // exist only while it's open, in a portal at body level: div#floating-ui-portal > div > menu.menu-NNN >
  // li[role="menuitem"].dropdownItem-NNN > ... > div.text-NNN. Matched by prefix, role and structure (the class
  // suffixes are generated). shared/form.js drives it as a `custom` dropdown (open, read, click, verify, close).
  const { click, key, kbd, waitFor, sleep, dbg } = AAF;
  // Custom questions use the same widget in a different spot (Larkmoor: "Will you now or in the future require ... to
  // sponsor an employment visa ...?", "Are you open to working onsite at least 4 days a week?", "Have you ever worked for
  // ...?" were never found: fields found listed only Gender and Race). There the button (class "button-NNN
  // inputGroupEligible-NNN", showing "Select an option") sits in plain divs, and the question's bodyImportant label is in
  // a sibling block of the question's div; the open list is menu[role="listbox"] > li[role="option"]. A dropdown button
  // is: type="button" (never the Apply submit), not inside an open menu, showing a placeholder ("Select an option",
  // "Please select", ...) or carrying inputGroupEligible in its class or sitting in Gem's input-NNN wrapper (the
  // self-ID one), with a question label in its question block: the nearest ancestor (up to 6 levels) holding a
  // bodyImportant label and no other control.
  const PLACEHOLDER = /^(please select|select\.*|select an? option\.*|select one|choose\.*|choose an? option\.*)$/i;
  const btnText = (b) => (b.innerText || b.textContent || "").trim().split("\n")[0].trim();
  const questionBlock = (b) => {
    for (let el = b.parentElement, i = 0; el && el !== document.body && i < 6; el = el.parentElement, i++) {
      const others = [...el.querySelectorAll("input:not([type=hidden]), textarea, select, button")].filter((c) => c !== b && !b.contains(c));
      if (others.length) return null;
      if (el.querySelector(LABEL)) return el;
    }
    return null;
  };
  const isDropBtn = (b) => {
    if (b?.tagName !== "BUTTON" || b.type !== "button" || b.closest('[role="listbox"], [role="menu"], menu')) return false;
    // Gem's self-ID dropdown (Notional): the button in an input-NNN div beside its label.
    if (b.parentElement?.matches(P("input")) && [...b.parentElement.children].some((c) => c !== b && c.matches(LABEL))) return true;
    const looks = PLACEHOLDER.test(btnText(b)) || /(^|\s)inputGroupEligible-/.test(b.className || "");
    return looks && !!questionBlock(b);
  };
  const menus = () =>
    [...document.querySelectorAll('#floating-ui-portal menu, #floating-ui-portal [role="menu"], menu[class^="menu-"], menu[class*=" menu-"]')]
      .filter((m, i, all) => all.indexOf(m) === i && visible(m) && m.querySelector('[role="menuitem"], [role="option"]'));
  const openMenu = () => menus().pop() || null;
  let owner = null; // the button whose menu we opened
  const closeAny = async () => {
    if (!openMenu()) return;
    key(document.activeElement && document.activeElement !== document.body ? document.activeElement : openMenu(), "Escape");
    if (await waitFor(() => !openMenu(), 500)) return;
    key(openMenu(), "Escape");
    await waitFor(() => !openMenu(), 500);
  };
  const itemText = (li) => ((li.querySelector(P("text")) || li).innerText || "").split("\n")[0].trim();
  const customSelect = {
    match: (el) => isDropBtn(el),
    controls: (root) => [...root.querySelectorAll('button[type="button"]')].filter((b) => isDropBtn(b) && visible(b)),
    searchable: () => false,
    menu: (f) => (owner === f.ctrl ? openMenu() : null),
    options: (f) =>
      owner === f.ctrl
        ? [...(openMenu()?.querySelectorAll('[role="menuitem"], [role="option"]') || [])].filter((li) => li.getAttribute("aria-disabled") !== "true" && visible(li)).map((el) => ({ el, text: itemText(el) })).filter((o) => o.text)
        : [],
    async open(f) {
      if (owner === f.ctrl && openMenu()) return openMenu();
      await closeAny(); // a leftover menu (another dropdown's) first
      owner = f.ctrl;
      click(f.ctrl);
      if (!(await waitFor(openMenu, 1500))) {
        kbd(f.ctrl, "keydown", "ArrowDown", 40);
        await waitFor(openMenu, 800);
      }
      if (!openMenu()) dbg(`${f.label.slice(0, 60)}: the Gem dropdown didn't open; button HTML: ${f.ctrl.outerHTML.slice(0, 300)}`);
      return openMenu();
    },
    async search() {},
    value: (f) => {
      const t = btnText(f.ctrl);
      return PLACEHOLDER.test(t) ? "" : t;
    },
    async close() {
      await closeAny();
      owner = null;
      await sleep(50);
    },
  };

  // The job's title (and company) as the page shows it, for the application tracker (shared/tracker.js).
  const jobMeta = () => {
    const root = formRoot();
    const head = [...document.querySelectorAll(`${P("jobPostingHeader")}, h1`)].find((el) => !root?.contains(el));
    return { role: (head?.innerText || "").trim().split("\n")[0] };
  };

  AAF.adapters.gem = AAF.makeFormAdapter({
    name: "gem",
    detect: () => location.hostname === "jobs.gem.com",
    formSel: "form",
    formRoot,
    hasForm,
    isEduField,
    labelSel: LABEL,
    uploadedCheck,
    fileBoxSel: "[class*='upload' i], [class*='dropzone' i], [class*='file' i], fieldset",
    keepPrefilled: true,
    plainLocationFallback: true,
    customSelect,
    jobInfo,
    jobMeta,
  });
})();
