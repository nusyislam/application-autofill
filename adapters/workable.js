// Application Autofill: Workable adapter (apply.workable.com/<company>/j/<shortcode>/apply/). A config for shared/form.js.
//
// Built from one real capture of form[data-ui="application-form"] before any upload (git-ignored; the committed fixtures
// are fake-data copies). Class names are generated ("styles--3IYUq") and never used; the stable hooks are data-ui
// attributes, ids, roles and aria-labelledby:
//   - the page is a single-page app with OVERVIEW / APPLICATION tabs, so the form can appear without a reload: detect()
//     is the host, and shared/main.js's 1.5 s tick shows the button once hasForm() finds the form;
//   - sections: div[data-ui="section"] > div[data-ui="section-fields"]; each has a "Clear" (data-ui="clear-section-N"),
//     which the navigation guard (shared/dom.js) never clicks, like the submit button (data-ui="apply-button") and the
//     "Import resume from" box (data-ui="autofill-button");
//   - standard inputs: #firstname, #lastname, #email, #headline, #address (a location search Workable prefills with a
//     guess; the hidden #city / #postcode / #country are set only when a suggestion is picked), the phone
//     (intl-tel-input: a country button + input#input_phone), textarea#summary, textarea#cover_letter; labels are the
//     span the control names with aria-labelledby; the required "*" is a sibling, required = aria-required;
//   - the job location comes from the page only (the header above the form); the extension makes no requests here;
//   - files: input[data-ui="avatar"] (Photo, never uploaded) and input[data-ui="resume"];
//   - Education / Experience: filled entry by entry through their own Add / editor / Update (fillSection below);
//   - custom questions: data-ui="QA_<n>". Text = input[data-ui^="QA_"]; Yes / No = fieldset[role=radiogroup] with
//     div[data-ui="option"][role=radio] wrappers (aria-checked) around a label holding an aria-hidden input (value
//     "true" / "false") and the text "YES" / "NO". Any other QA_ widget is left alone, outlined yellow and logged.

(() => {
  const AAF = globalThis.AAF;
  if (!AAF.once("adapter:workable")) return;
  const { visible, click, key, waitFor, sleep, dbg, norm, mark, typeInto, splitAlts } = AAF;
  const text = (el) => (el?.innerText || el?.textContent || "").replace(/\s+/g, " ").trim();
  const FORM = 'form[data-ui="application-form"]';
  const formRoot = () => document.querySelector(FORM);
  const hasForm = () => !!formRoot();
  const profile = () => AAF.state?.profile || {};
  const once = new Set();
  const logOnce = (k, msg) => {
    if (once.has(k)) return;
    once.add(k);
    dbg(msg);
  };

  // A radio group's question: the element its fieldset names with aria-labelledby (the option wrappers name the question
  // and their own "YES" / "NO", so the fieldset's is the one to read).
  function fieldInfo(ctrl) {
    if ((ctrl.type || "").toLowerCase() !== "radio") return null;
    const fs = ctrl.closest('fieldset[aria-labelledby], [role="radiogroup"][aria-labelledby]');
    const t = (fs?.getAttribute("aria-labelledby") || "").split(/\s+/).map((id) => text(document.getElementById(id))).join(" ").trim();
    return t ? { label: t } : null;
  }

  // ----------------------------------------------------------- custom questions we know, and the ones we don't
  const QA = '[data-ui^="QA_"]';
  const TEXTLIKE = ["text", "email", "url", "tel", "number", ""];
  // Known: a text-like input, a textarea, a radio group of role=radio options. Anything else (select, checkbox, date,
  // file, combobox, ...) is not guessed at.
  function knownQA(el) {
    if (el.tagName === "INPUT") return TEXTLIKE.includes((el.getAttribute("type") || "").toLowerCase());
    if (el.tagName === "TEXTAREA") return true;
    if (el.matches('fieldset[role="radiogroup"], [role="radiogroup"]')) {
      const inputs = [...el.querySelectorAll("input, select, textarea, [role='combobox']")];
      return inputs.length > 0 && inputs.every((i) => i.type === "radio") && !!el.querySelector('[role="radio"]');
    }
    return false;
  }
  const unknownQA = (root = formRoot()) => [...(root?.querySelectorAll(QA) || [])].filter((el) => !el.parentElement?.closest(QA) && !knownQA(el));
  // Controls inside an unknown widget never become fields (shared/form.js ignoreSel).
  const UNKNOWN_CTRL = [
    `${QA}:not(input):not(textarea):not([role="radiogroup"]) :is(input, select, textarea)`,
    `select${QA}`,
    `input${QA}:is([type="checkbox"], [type="radio"], [type="date"], [type="file"], [type="datetime-local"], [type="month"], [type="time"], [role="combobox"])`,
    `${QA}[role="radiogroup"] :is(select, textarea, input:not([type="radio"]))`,
  ].join(", ");
  const fieldBox = (el) => el.closest('[data-ui="section-fields"] > *') || el.parentElement || el;
  const labelOf = (el) => {
    const ids = (el.getAttribute("aria-labelledby") || el.querySelector("[aria-labelledby]")?.getAttribute("aria-labelledby") || "").split(/\s+/);
    const t = ids.map((id) => text(document.getElementById(id))).filter(Boolean)[0];
    return (t || text(fieldBox(el).querySelector("label, strong")) || "(no label)").replace(/^\*\s*/, "");
  };

  // Logged and outlined before the fill (after the resume): the photo and every QA_ widget we don't know.
  function reportSkipped() {
    const root = formRoot();
    if (!root) return;
    if (root.querySelector('input[type="file"][data-ui="avatar"]')) dbg("Photo: skipped (a photo is never uploaded)");
    for (const el of unknownQA(root)) {
      const ui = el.getAttribute("data-ui");
      const ctrl = el.matches("input, select, textarea") ? el : el.querySelector("input, select, textarea, [role]") || el;
      dbg(
        `unknown Workable question widget, not filled (left for you, yellow; please send this): "${labelOf(el).slice(0, 80)}" ` +
          `<${el.tagName.toLowerCase()}> role=${el.getAttribute("role") || "-"} data-ui=${ui} type=${el.getAttribute("type") || "-"}; ` +
          `inner control <${ctrl.tagName.toLowerCase()}> role=${ctrl.getAttribute("role") || "-"} type=${ctrl.getAttribute("type") || "-"}; HTML: ${el.outerHTML.slice(0, 300)}`
      );
      mark({ c: fieldBox(el), label: labelOf(el) }, "needs");
    }
  }

  // ----------------------------------------------------------- Education / Experience
  // div[data-ui="education" | "experience"]: a button[data-ui="add-section"] (disabled while the section's editor is
  // open), saved entries as li > div[data-ui="group"] with dd[data-ui=<field>] (education: school, field_of_study,
  // degree, period; experience: assumed title, company, industry, period, logged the first time), and, after Add,
  // li > div[data-ui="editor"] with its own inputs and button[data-ui="save-section"] ("Update"). Both editors use the
  // same ids (start_date, end_date), so every field is found inside its editor, never by a document-level id.
  // Entries: the profile's education / experiences in their order (as Workday). One editor at a time: Add, fill, Update,
  // then a new saved entry must appear and the editor close. An entry already saved (school; title + company) is kept,
  // so a second Fill never duplicates; a saved entry that matches none of yours is left alone and logged. An editor
  // already open (yours) means the section is left as is. Update that doesn't save: the editor stays open, yellow, its
  // complaint logged, and that section stops. Edit / Delete / Cancel are never clicked (shared/dom.js).
  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const monthNum = (m) => {
    const t = String(m || "").trim().toLowerCase();
    if (/^\d{1,2}$/.test(t) && +t >= 1 && +t <= 12) return +t;
    const i = MONTHS.indexOf(t.slice(0, 3));
    return i >= 0 ? i + 1 : 0;
  };
  // "MM/YYYY", or "" with the reason when the profile lacks the month or year.
  const mmYYYY = (month, year) => {
    const y = String(year || "").trim();
    const m = monthNum(month);
    return /^\d{4}$/.test(y) && m ? { v: `${String(m).padStart(2, "0")}/${y}` } : { v: "", why: !/^\d{4}$/.test(y) ? "no year in your profile" : "no month in your profile" };
  };
  // Workable rejects an end date after this month (checked by hand: Education's 05/2027 wouldn't save; it saved without
  // one). Such a date isn't typed: left blank and logged, not a failure.
  const notFuture = (d) => {
    if (!d.v) return d;
    const [m, y] = d.v.split("/").map(Number);
    const t = AAF.today();
    return y * 12 + m > t.year * 12 + t.month ? { v: "", future: d.v } : d;
  };
  // A role's saved description (the same text Workday's Role Description gets), as is: never a rule rewrite, Claude or a
  // draft. Longer than the box's maxlength: cut at the last line break that fits (else a sentence end, else a space).
  const roleText = (x) => String(x.description || "").replace(/\r\n?/g, "\n").trim();
  function fitLength(el, v, what) {
    const max = el.maxLength > 0 ? el.maxLength : 0;
    if (!max || v.length <= max) return v;
    let i = v.lastIndexOf("\n", max);
    let how = "a line break";
    if (i <= 0) {
      const m = [...v.slice(0, max + 1).matchAll(/[.!?](?=\s)/g)].pop();
      i = m ? m.index + 1 : v.lastIndexOf(" ", max);
      how = m ? "a sentence end" : "a space";
    }
    const out = v.slice(0, i > 0 ? i : max).trimEnd();
    dbg(`${what}: summary is ${v.length} characters, the box takes ${max}; cut at ${how} to ${out.length}`);
    return out;
  }
  const degreeText = (x) => splitAlts(String(x.degreeOptions || x.degree || "").split("\n")[0] || "")[0] || "";
  // What each kind puts in its editor, in order (name -> value / reason), and how a saved entry is recognized.
  const KINDS = {
    education: {
      label: "Education",
      list: (p) => (p.education || []).filter((x) => x?.school),
      name: (x) => x.school,
      fields(x, p) {
        const grad = AAF.parseDate?.(p.expectedGraduation || "");
        const endMonth = x.endMonth || (grad?.year && String(grad.year) === String(x.endYear || grad.year) ? grad.month : "");
        const end = mmYYYY(endMonth, x.endYear || grad?.year);
        return [["school", { v: x.school }], ["field_of_study", { v: x.field || "" }], ["degree", { v: degreeText(x) }], ["start_date", mmYYYY(x.startMonth, x.startYear)], ["end_date", notFuture(end)]];
      },
      same(g, x) {
        const names = [x.school, ...String(x.schoolAliases || "").split(/[|,]/)].map((s) => norm(s)).filter(Boolean);
        const shown = norm(g.dd.school || g.text);
        return names.some((n) => (g.dd.school ? shown === n : ` ${shown} `.includes(` ${n} `)));
      },
      diff: (g, x) => [["field_of_study", x.field], ["degree", degreeText(x)]],
    },
    experience: {
      label: "Experience",
      list: (p) => (p.experiences || []).filter((x) => x?.title || x?.company),
      name: (x) => [x.title, x.company].filter(Boolean).join(" at "),
      current: (x) => !!x.current || !String(x.endYear || "").trim(),
      fields(x) {
        const cur = KINDS.experience.current(x);
        return [["title", { v: x.title || "" }], ["company", { v: x.company || "" }], ["industry", { v: x.industry || "" }], ["summary", { v: roleText(x), why: "no description for this role in your profile" }], ["start_date", mmYYYY(x.startMonth, x.startYear)], ["current", { v: cur }], ["end_date", cur ? { v: "", why: "current job" } : notFuture(mmYYYY(x.endMonth, x.endYear))]];
      },
      same(g, x) {
        const t = norm(x.title || "");
        const c = norm(x.company || "");
        if (g.dd.title || g.dd.company) return norm(g.dd.title || "") === t && (norm(g.dd.company || "") === c || (!!g.dd.company && AAF.sameCompany?.(g.dd.company, x.company)));
        const all = ` ${norm(g.text)} `;
        return (!t || all.includes(` ${t} `)) && (!c || all.includes(` ${c} `));
      },
      diff: (g, x) => [["industry", x.industry]],
    },
  };
  const groupsIn = (sec) =>
    [...sec.querySelectorAll('[data-ui="group"]')].map((el) => {
      const dd = {};
      for (const d of el.querySelectorAll("dd[data-ui]")) dd[d.getAttribute("data-ui")] = text(d);
      return { el, dd, text: text(el) };
    });
  const editorIn = (sec) => [...sec.querySelectorAll('[data-ui="editor"]')].find((e) => e.isConnected) || null;
  const calendarOpen = () => [...document.querySelectorAll(".react-datepicker, .react-datepicker__month-container")].find(visible);

  async function typeChecked(el, v, what) {
    await typeInto(el, v);
    if (calendarOpen()) key(el, "Escape"); // the month picker opens on focus; never used
    await sleep(150);
    if (el.value === v) return true;
    dbg(`${what}: typed "${v}" but it shows "${el.value}"; typing it once more`);
    await typeInto(el, v);
    if (calendarOpen()) key(el, "Escape");
    await sleep(150);
    return el.value === v;
  }
  // A long text box (a role summary): set in one go with the native setter + input / change, then blurred, and read back;
  // typing it character by character (typeInto) took a live run from 26 s to 98 s with six summaries (a React render per
  // key). Only a value that doesn't stick is typed, logged. Returns how it was set, or "" when even typing failed.
  async function setLongText(el, v, what) {
    const t0 = AAF.now();
    el.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    AAF.nativeSet(el, v);
    el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    el.dispatchEvent(new FocusEvent("blur"));
    await sleep(150);
    if (el.value === v) return `set in one go, ${AAF.now() - t0} ms`;
    dbg(`${what}: summary didn't stick when set in one go (shows ${el.value.length} of ${v.length} characters); typing it character by character`);
    const t1 = AAF.now();
    return (await typeChecked(el, v, `${what} summary`)) ? `typed character by character, ${AAF.now() - t1} ms` : "";
  }
  async function setCurrent(ed, want, what) {
    const box = ed.querySelector('[role="checkbox"]#current') || ed.querySelector('input[name="current"]')?.closest('[role="checkbox"]');
    if (!box) {
      dbg(`${what}: no "I currently work here" box in the editor`);
      return !want;
    }
    const on = () => box.getAttribute("aria-checked") === "true";
    if (on() === want) return true;
    click(box);
    await waitFor(() => on() === want, 800);
    // Not registered: the shared setter (label, wrapper, input, each verified with checked + aria-checked).
    const input = box.querySelector('input[type="checkbox"]');
    if (on() !== want && input) await AAF.setChecked(input, want, `${what} "I currently work here"`);
    dbg(`${what}: "I currently work here" ${on() === want ? (want ? "checked" : "unchecked") : `didn't register (aria-checked=${box.getAttribute("aria-checked")})`}`);
    return on() === want;
  }
  // The editor's complaint after a failed Update: error texts, invalid fields, empty required ones.
  function complaint(ed) {
    const errs = [...ed.querySelectorAll('[id$="_error"], [role="alert"]')].map(text).filter(Boolean);
    const bad = [...ed.querySelectorAll('input, textarea')].filter((i) => i.getAttribute("aria-invalid") === "true" || i.getAttribute("data-error") === "true" || (i.required && !i.value)).map((i) => i.name || i.id);
    return [errs.length ? `errors: ${JSON.stringify(errs)}` : "", bad.length ? `fields: ${bad.join(", ")}` : ""].filter(Boolean).join("; ") || "no error shown";
  }
  const loggedKeys = new Set();
  async function fillSection(kind, p) {
    const K = KINDS[kind];
    const sec = formRoot()?.querySelector(`[data-ui="${kind}"]`);
    if (!sec) return dbg(`${K.label}: no section on this form`);
    const entries = K.list(p);
    const saved = groupsIn(sec);
    if (saved.length && !loggedKeys.has(kind)) {
      loggedKeys.add(kind);
      dbg(`${K.label}: ${saved.length} saved entr${saved.length === 1 ? "y" : "ies"} on the form (fields: ${Object.keys(saved[0].dd).join(", ") || "none named, matched by text"})`);
    }
    for (const g of saved) {
      if (!entries.some((x) => K.same(g, x))) dbg(`${K.label}: saved entry "${(Object.values(g.dd).join(" | ") || g.text).slice(0, 100)}" matches none of your entries; left as is`);
    }
    if (!entries.length) return dbg(`${K.label}: no entries in your profile; nothing added`);
    if (editorIn(sec)) {
      dbg(`${K.label}: an editor is already open (not ours); the section is left as is`);
      return;
    }
    for (const [i, x] of entries.entries()) {
      const what = `${K.label} ${i + 1} ("${K.name(x)}")`;
      const have = groupsIn(sec).find((g) => K.same(g, x));
      if (have) {
        const diffs = K.diff(have, x).filter(([k, v]) => v && have.dd[k] != null && norm(have.dd[k]) !== norm(v)).map(([k, v]) => `${k} "${have.dd[k]}" (yours "${v}")`);
        dbg(`${what}: already saved on the form, kept${diffs.length ? `; it differs from your profile in ${diffs.join(", ")}, left as is` : ""}`);
        AAF.countKept({ c: have.el, label: what });
        continue;
      }
      const add = sec.querySelector('button[data-ui="add-section"]');
      if (!add || add.disabled || add.getAttribute("aria-disabled") === "true") return dbg(`${what}: the "Add" button is ${add ? "disabled" : "missing"}; stopped`);
      const before = groupsIn(sec).length;
      click(add);
      const ed = await waitFor(() => editorIn(sec), 2000);
      if (!ed) return dbg(`${what}: clicked "Add", but no editor opened; stopped`);
      const q = (name) => ed.querySelector(`[name="${name}"]`);
      const done = [];
      const summaries = [];
      for (const [name, val] of K.fields(x, p)) {
        if (name === "current") {
          await setCurrent(ed, val.v, what);
          if (val.v) done.push("current");
          continue;
        }
        const el = q(name);
        if (!el) {
          if (val.v) dbg(`${what}: no "${name}" field in the editor`);
          continue;
        }
        if (!val.v && val.future) {
          dbg(`${what}: ${name}: Workable doesn't accept future dates (expected ${val.future}), left blank`);
          continue;
        }
        if (!val.v) {
          if (val.why && name !== "end_date") dbg(`${what}: ${name} left blank (${val.why})`);
          else if (val.why === "current job") dbg(`${what}: end_date left blank (current job${el.disabled || !visible(el) ? "; the form hid / disabled it" : ""})`);
          else if (val.why) dbg(`${what}: end_date left blank (${val.why})`);
          continue;
        }
        if (el.disabled || !visible(el)) {
          dbg(`${what}: ${name} is hidden / disabled in the editor; not filled`);
          continue;
        }
        if (name === "summary") {
          const v = fitLength(el, val.v, what);
          const ok = await setLongText(el, v, what);
          if (ok) summaries.push([el, v]);
          done.push(ok ? `summary (${v.length} characters, ${ok})` : `summary FAILED (shows ${el.value.length} characters)`);
          continue;
        }
        const ok = await typeChecked(el, val.v, `${what} ${name}`);
        done.push(ok ? `${name} "${val.v}"` : `${name} FAILED (shows "${el.value.slice(0, 60)}")`);
      }
      dbg(`${what}: filled ${done.join(", ")}`);
      const save = ed.querySelector('button[data-ui="save-section"]');
      if (!save) {
        dbg(`${what}: no "Update" button in the editor; left open for you`);
        mark({ c: ed, label: what }, "needs");
        return;
      }
      // The summary must still hold its text when Update is clicked (a re-render could have reset it).
      for (const [el, v] of summaries) {
        if (el.value === v) continue;
        dbg(`${what}: summary reset before Update (shows ${el.value.length} characters); setting it again`);
        await setLongText(el, v, what);
      }
      click(save);
      const ok = await waitFor(() => !editorIn(sec) && groupsIn(sec).length > before && groupsIn(sec).some((g) => K.same(g, x)), 3000);
      if (!ok) {
        const open = editorIn(sec);
        dbg(`${what}: "Update" didn't save${open ? ` (the editor is still open; ${complaint(open)})` : " (no saved entry for it appeared)"}; left for you (yellow), the rest of ${K.label} is not added`);
        if (open) mark({ c: open, label: what }, "needs");
        return;
      }
      const g = groupsIn(sec).find((y) => K.same(y, x));
      dbg(`${what}: saved (${Object.entries(g.dd).map(([k, v]) => `${k} "${v}"`).join(", ") || g.text.slice(0, 80)})`);
      mark({ c: g.el, label: what }, "review");
      AAF.countFill({ c: g.el, label: what });
    }
  }

  // ----------------------------------------------------------- address (plain text)
  // Workable's Address box is plain text on a live page: typing shows no suggestion list (checked by hand), so it's typed
  // like any text box (the shared rule gives "City, State, Country", blue; a prefilled guess that differs is replaced, the
  // same text is kept). Its hidden #city / #postcode / #country stay empty (they're only set by a picker this box doesn't
  // show): said once after the fill, never a retype or a wait.
  const hidden = () => {
    const r = formRoot();
    const v = (n) => r?.querySelector(`input[name="${n}"]`)?.value || "";
    return { city: v("city"), postcode: v("postcode"), country: v("country") };
  };
  function noteHidden() {
    const box = formRoot()?.querySelector('input[data-ui="address"]');
    if (!box?.value.trim()) return;
    const h = hidden();
    if (h.city || h.postcode || h.country) return;
    dbg(`address: "${box.value.trim()}" typed as plain text; Workable's hidden city / postcode / country are empty (no suggestion list on this box), left as they are`);
  }

  // ----------------------------------------------------------- phone (intl-tel-input)
  // The country button shows the selected country (title / aria-label; US +1 by default). Your phone country (else your
  // country) already selected: the national number is typed (a leading +<code> / US 1 taken off). Another country: the
  // list is opened from the button, your country's row clicked, the button read back; anything that doesn't take is left
  // for you (a number under the wrong country is worse than none).
  const phone = {
    match: (f) => !!f.ctrl.closest?.(".iti") || f.ctrl.hasAttribute?.("data-intl-tel-input-id"),
    async prepare(f, s) {
      const p = profile();
      const wrap = f.ctrl.closest(".iti") || f.c;
      const btn = wrap.querySelector('.iti__selected-country, button[aria-controls*="country"]');
      const rows = () => [...document.querySelectorAll(`#${CSS.escape(btn?.getAttribute("aria-controls") || "none")} li[data-iso2], .iti__country-list li[data-iso2]`)];
      const nameOf = (li) => text(li.querySelector(".iti__country-name") || li).replace(/\s*\(\+\d+\)\s*$/, "").trim();
      const shown = () => btn?.getAttribute("title") || (btn?.getAttribute("aria-label") || "").replace(/^.*currently selected\s*/i, "").replace(/\s*\(\+\d+\)\s*$/, "");
      const want = String(p.phoneCountry || p.country || "").trim();
      const digits = String(s).replace(/\D/g, "");
      const national = (dial) => {
        if (/^\s*\+/.test(String(s)) && digits.startsWith(dial)) return digits.slice(dial.length);
        if (dial === "1" && digits.length === 11 && digits[0] === "1") return digits.slice(1);
        return String(s).trim();
      };
      if (!btn) {
        dbg("phone: no country button found next to the number; typing it as saved");
        return String(s);
      }
      if (!want) {
        dbg(`phone: no phone country or country in your profile; kept "${shown()}" and typed the number as saved`);
        return String(s);
      }
      const alts = [].concat(AAF.countryAlts?.({ country: want }) || want).map(norm);
      const target = rows().find((li) => alts.includes(norm(nameOf(li))));
      if (!target) {
        dbg(`phone: your country "${want}" isn't in the phone country list; left for you`);
        return null;
      }
      const dial = target.getAttribute("data-dial-code") || "";
      const isSel = () => norm(shown()) === norm(nameOf(target));
      if (isSel()) {
        const nat = national(dial);
        dbg(`phone: country "${shown()}" (+${dial}) already selected (your ${p.phoneCountry ? "phone country" : "country"}); typing the national number "${nat}"`);
        return nat;
      }
      const was = shown();
      click(btn);
      const open = await waitFor(() => visible(target), 1500);
      if (!open) {
        dbg(`phone: the country list didn't open (selected: "${was}", want "${nameOf(target)}"); left for you`);
        return null;
      }
      click(target);
      const ok = await waitFor(isSel, 1500);
      if (visible(target)) key(btn, "Escape");
      if (!ok) {
        dbg(`phone: clicked "${nameOf(target)}" in the country list, but the button still shows "${shown()}"; left for you`);
        return null;
      }
      const nat = national(dial);
      dbg(`phone: country changed from "${was}" to "${shown()}" (+${dial}, your ${p.phoneCountry ? "phone country" : "country"}); typing the national number "${nat}"`);
      return nat;
    },
  };

  // ----------------------------------------------------------- resume
  // Attached first (shared/form.js fillSections runs before the main pass), then the form is left to settle, then every
  // text field is compared with its value before the upload: a parse that overwrote fields is logged.
  let beforeVals = null;
  const snapshot = () => {
    const out = {};
    for (const el of formRoot()?.querySelectorAll('input:not([type="file"]):not([type="radio"]):not([type="checkbox"]):not([type="hidden"]), textarea') || []) {
      const k = el.id || el.name;
      if (k) out[k] = el.value || "";
    }
    return out;
  };
  const changedSince = () => {
    const now = snapshot();
    return Object.keys({ ...beforeVals, ...now }).filter((k) => (beforeVals?.[k] ?? "") !== (now[k] ?? ""));
  };
  function uploadedCheck(input, name) {
    const box = input.closest('[data-role="dropzone"]')?.parentElement || input.parentElement;
    const stem = String(name || "").toLowerCase().replace(/\.[a-z0-9]+$/, "").slice(0, 8);
    return !!stem && text(box).toLowerCase().includes(stem);
  }
  async function afterUpload() {
    const now0 = AAF.now();
    await waitFor(() => changedSince().length > 0, 3000);
    const ch = changedSince();
    const now = snapshot();
    beforeVals = null;
    return ch.length
      ? `resume upload: ${ch.length} field${ch.length === 1 ? "" : "s"} changed after the upload (${ch.map((k) => `#${k}`).join(", ")}; first after ${AAF.now() - now0} ms); the fill compares them with your profile`
      : `resume upload: no field changed within 3 s after the upload (${Object.keys(now).length} text fields checked)`;
  }

  // ----------------------------------------------------------- job posting (from the page only; no requests)
  // The job header above the form, outside it, reads "City, State, Country" (with workplace / type beside it). Found by
  // data-ui first (assumed names: job-location / job-locations / location; the header hasn't been captured), else by
  // structure: the last h1 / h2 before the form, its header block (the ancestor just below the one holding the form),
  // and the first line or " · "-separated piece there that reads as 2-3 comma-separated place parts. Logged with how it
  // was found, or why it gave up. The description: a job-description block outside the form, if the tab has one.
  const PLACE_LINE = /^[A-Za-zÀ-ÿ.'’ -]{2,40}(, [A-Za-zÀ-ÿ.'’ -]{2,40}){1,2}$/;
  function jobLocation() {
    const form = formRoot();
    if (!form) return { location: "", why: "no form on the page" };
    const outside = (el) => !!el && !form.contains(el) && !el.contains(form);
    const byUi = [...document.querySelectorAll('[data-ui="job-location"], [data-ui="job-locations"], [data-ui="location"]')].find((el) => outside(el) && text(el));
    if (byUi) {
      const all = splitPlaces(byUi);
      const places = all.filter((t) => PLACE_LINE.test(t));
      return { locations: places.length ? places : all, how: `data-ui "${byUi.getAttribute("data-ui")}"` };
    }
    const before = (el) => !!(el.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING);
    const h = [...document.querySelectorAll("h1, h2")].filter((x) => outside(x) && before(x) && visible(x)).pop();
    if (!h) return { location: "", why: "no job header (h1 / h2) above the form" };
    let block = h;
    while (block.parentElement && !block.parentElement.contains(form)) block = block.parentElement;
    const pieces = [...block.querySelectorAll("*")]
      .filter((el) => el !== h && !h.contains(el) && !el.children.length && visible(el))
      .flatMap((el) => splitPlaces(el))
      .map((t) => t.replace(/^(location|locations)\s*:\s*/i, "").trim())
      .filter(Boolean);
    const places = pieces.filter((t) => PLACE_LINE.test(t)).filter((t, i, a) => a.findIndex((x) => norm(x) === norm(t)) === i);
    if (places.length) return { locations: places, how: `the job header under "${text(h).slice(0, 60)}" (by structure)` };
    return { locations: [], why: `no line in the job header under "${text(h).slice(0, 60)}" reads as "City, State, Country" (lines: ${JSON.stringify(pieces.slice(0, 6))})` };
  }
  // A location element may hold several (Fernhollow's third job: "Stamford, Connecticut, United States New York, New York,
  // United States" was read as one): one per child element, else per line, then split at " · " / "•" / "|" / ";", and a
  // run-on text after a country name followed by a capital ("..., United States New York, ..."). Each once.
  const COUNTRY_END = /\b(United States of America|United States|USA|Canada|United Kingdom|UK|India|Germany|France|Ireland|Netherlands|Australia|Singapore|Mexico|Brazil|Spain|Israel|Japan)\s+(?=[A-Z])/g;
  function splitPlaces(el) {
    const kids = [...el.children].map(text).filter(Boolean);
    const lines = String(el.innerText || "").split(/\n+/).map((s) => s.trim()).filter(Boolean);
    const base = kids.length > 1 ? kids : lines.length > 1 ? lines : [text(el)];
    return base
      .flatMap((t) => t.split(/\s*[·•|;]\s*/))
      .flatMap((t) => t.replace(COUNTRY_END, "$1\n").split("\n"))
      .map((s) => s.trim())
      .filter(Boolean)
      .filter((t, i, a) => a.findIndex((x) => norm(x) === norm(t)) === i);
  }
  async function jobInfo() {
    const r = jobLocation();
    const locs = r.locations || [];
    dbg(locs.length ? `job location${locs.length > 1 ? `s (${locs.length})` : ""}: ${JSON.stringify(locs)} from ${r.how}` : `job location: not found on the page (${r.why}); nothing is requested from the network`);
    const form = formRoot();
    const desc = [...document.querySelectorAll('[data-ui="job-description"], [data-ui="job-requirements"], [data-ui="job-benefits"]')].filter((el) => !form?.contains(el)).map(text).join("\n\n");
    // Several locations as one "; "-separated string: the office-attendance rule (shared inMetro) matches any of them.
    return { location: locs.join("; "), description: desc.slice(0, 12000) };
  }

  // The job's title (and company) as the page shows it, for the application tracker (shared/tracker.js).
  const jobMeta = () => {
    const form = formRoot();
    const heads = [...document.querySelectorAll('[data-ui="job-title"], h1, h2')].filter((h) => !form?.contains(h) && visible(h));
    const h = heads.find((x) => x.getAttribute("data-ui") === "job-title") || heads.filter((x) => !form || x.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).pop();
    return { role: h ? text(h) : "" };
  };

  const A = AAF.makeFormAdapter({
    name: "workable",
    detect: () => location.hostname === "apply.workable.com",
    formSel: FORM,
    formRoot,
    hasForm,
    // Workable's own Education is the section editors (fillSection). Custom questions about school / GPA / graduation go
    // through the main-pass rules (graduation year, the fixed-education-label fallback from your first entry: blue,
    // never Claude), not the form.js education step, which fills them without an outline.
    isEduField: () => false,
    fieldInfo,
    // An Education / Experience editor's fields are filled by fillSection, never the main pass (one left open is yours).
    ignoreSel: `${UNKNOWN_CTRL}, input[data-ui="avatar"], .iti__country-container *, [data-ui="editor"] *`,
    phone,
    fileBoxSel: '[data-role="dropzone"]',
    skipFile: (input) => input.getAttribute("data-ui") !== "resume" && /avatar|photo|cover/i.test(`${input.getAttribute("data-ui") || ""} ${input.id} ${input.name}`),
    uploadedCheck,
    beforeUpload: () => (beforeVals = snapshot()),
    afterUpload,
    keepPrefilled: true,
    jobInfo,
    jobMeta,
  });
  const fillSections = A.fillSections;
  A.fillSections = async (p, stats) => {
    await fillSections(p, stats); // the resume first, then the form settles
    await fillSection("education", p);
    await fillSection("experience", p);
    reportSkipped();
  };
  const fillLate = A.fillLate;
  A.fillLate = async (p, stats, opts) => {
    await fillLate(p, stats, opts);
    if (!opts?.late) noteHidden();
  };
  AAF.adapters.workable = A;
})();
