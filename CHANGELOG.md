# Changelog

Company names in this file are fictional stand-ins for the job postings that taught each fix.

## Unreleased

## 1.2.0 (2026-12-11)

### New

- Earliest start date (Options, Fixed answers, next to Notice period): when set, start date and availability questions are answered from it, outlined blue. Text boxes get the date in the format the question asks for ("06/01/2027", "06/2027", "June 2027"; "June 1, 2027" when it doesn't say), date boxes the date itself, and lists like "Immediately / Within 2 weeks / 1-3 months / 3+ months" the option that holds the time until your date. Yes / No questions naming a date ("Are you available to start in June 2027?", "Can you start before May 1, 2027?") are answered by comparing the dates. Questions that also ask about deadlines or timelines get "Earliest start: June 1, 2027", outlined yellow so you can add the rest. Left for you, and logged: an empty setting (as before), a date that has passed ("update it in Options"), a vague date in the question ("this summer"), a list where no option clearly holds your date, and cohort / term choices. Never sent to Claude, never learned.
- Learning on every application portal (Greenhouse, Lever, Ashby, Gem, iCIMS, Rippling, Workable): when you submit (your click on the page's submit / apply button, or the form's submit; also when you leave the page), the answers you gave or changed yourself are learned, including answers in dropdowns that open a separate menu (Gem). Answers the extension filled and you left alone are never learned, and the same filters apply as before (no EEO, legal agreements, pay, start dates, AI-usage questions, or name / contact fields). The submit itself is never held up. A draft you rewrote is learned for that company only and offered again, outlined blue, on that company's next application. Workday learning is unchanged.
- Workable (apply.workable.com): application forms are filled, built from a captured form and not yet run on a live posting. The resume is attached first; name, email, phone, address, links and Yes / No questions follow, with the same rules as the other portals. The "Autofill page" button floats at the bottom right as on the other sites, and appears when you switch to the Application tab (no reload needed). Never clicked: Submit application, each section's Clear, and "Import resume from". Not filled, by design: the photo, the profile summary and the cover letter box. A headline is filled only from one in your profile. Question types not seen yet (dropdowns, checkboxes, dates) are outlined yellow and logged for a later update. New permission: access to apply.workable.com.
- Workable Education and Experience: each school and job in your profile is added in order (Add, fill, Update), one at a time; a current job gets "I currently work here" and no end date. Each job's Summary gets that job's saved description as is (cut at a line break if the box has a length limit). An end date after this month is left blank, because Workable won't accept one (logged, not an error). Entries already saved on the form are kept, so filling twice never duplicates; an entry you added by hand is left alone. If Update doesn't save, the editor stays open, outlined yellow, and the log says what it complained about. Edit, Delete and Cancel are never clicked.
- Phone with a country picker (Workable): the country is set from your phone country (else your country) and the national number is typed; if the country can't be set, the phone is left for you.
- Address boxes that ask for "your city, region, and country" get "City, State, Country" from your profile, never the street. On Workable the box is plain text: it's typed (or kept when it already shows your text) and outlined blue, with no wait for suggestions.

### Fixed

- Workday dates: every From / To (and the graduation date) logged as filled, but after Save and Continue Workday said "Invalid Date: /2026": the month never registered. The extension now types each part of the date the way you would (no clearing of an empty part first, which appears to wipe the part before it), then reads back what Workday shows. A part that didn't take is typed once more; if it still doesn't show, the date is outlined yellow and the log says what Workday shows ("MM/2026").
- Self-identification questions with legal text (Lever): "If you believe you belong to any of the categories of protected veterans listed below ..." was left for you as a pay question, because its legal text says "entitled to compensation". Veteran, disability, gender and race questions are now recognized by the question itself, before the pay, legal and other never-Claude rules, and answered from your Options settings ("I am not a protected veteran"). The pay rule never takes a veteran or disability question.
- Short one-line questions are drafted (Ashby, Wrenfield): "Why Us?" and "Why You?", optional one-line boxes with the placeholder "Type here...", were skipped as "not a question". A short label now counts as a question when it ends in "?", starts with Why / What / How / Tell / Describe / Share, or is a known open-ended prompt ("Why us", "Why you", "Why <company>", "Why this role", "Anything else"). "Why Us?" / "Why <company>?" get the why-this-company draft, "Why You?" a why-me / fit draft, in the same request as the form's other drafts, so they use different projects where they can. Drafts for one-line boxes are 1-2 sentences, and within the box's character limit when it has one (cut at a sentence end, logged). Textareas keep their length. A bare "Website", "Portfolio" or "Pronouns" is handled as before.
- A drafted or Claude answer containing "|" was cut at the first "|" ("Northwind | Contoso | ..." became "Northwind"). Answers are now typed exactly as written.
- Questions asking you to list your employers ("Please name your employers till date ... [ Company1 | Company2 ]", "List your previous employers") are answered from your work history, most recent first, each company once, with the separator the question shows.
- A Workable job with two locations was read as one run-on location; each location is now read separately, and office questions match either.
- A number box that shows the number with a thousands separator after you leave it ("2027" becomes "2,027") was taken for a wrong value, filled again and left yellow. The same number with grouping separators now counts as filled, and a prefilled "2,027" that matches your profile is kept.
- "Are you authorized to work in the U.S. without current or future visa sponsorship?" (Fernhollow) was answered No. Being able to work without sponsorship, however it's worded, is the work-authorization question (Yes for a U.S. citizen); only needing sponsorship is the sponsorship question.
- "When did you join your current employer? (Year/Month)" got the company's name; it now gets your current job's start date in the format the question asks for ("2026/11", "11/2026", or "November 2026" with no hint).
- Total work experience is now answered ("Please mention the number of years of work experience", "Total Work Experience: Years / Months", a list of ranges): every job in your profile counts, internships, fellowships, part-time and TA roles included, with overlapping jobs counted once and a current job up to this month. Questions about a particular domain, skill or tool, relevant experience, or experience after graduating are still left for you; questions that leave internships out still get your full-time years.
- "Which year did you graduate?" was left for you; past-tense graduation questions now get your graduation year (or the date in the format the question asks for).
- "UG/PG Completion Year" and "CGPA" were left for you: a completion year now gets your graduation year (your education's end date when you've graduated), and CGPA / Cumulative GPA get your saved GPA (left for you, and logged, when there is none).
- "Will you require work authorization of any kind?" (Fernhollow) was answered with the work-authorization Yes, which says you need it. Requiring or needing work authorization (or a work permit / work visa) is now the sponsorship question, answered from your sponsorship setting (on every portal).
- "Will you now or in the future require sponsorship for work authorization in the U.S. or Canada?" (Quillmark) was answered Yes: when the sponsorship No matched none of the options, the work-authorization rule answered instead. A question about needing sponsorship always gets your sponsorship answer, even when it also says "work authorization" or names several countries (answered for the U.S. when it's one of them); if that answer matches no option, the question is left for you.
- "Are there any limitations on your authorization that would prevent you from working at Quillmark after a certain date?" was answered Yes. Questions about limits, restrictions, an expiry or a time limit on your work authorization now answer No when you don't need sponsorship (left for you when you do or haven't said).
- An essay about an in-office culture ("... What draws you to an environment like that?") got "Yes" from the office rule. In a text box or textarea, a Yes / No from a rule is used only when the question reads as yes / no (it starts with Are / Is / Will / Would / Can / Could / Do / Does / Did / Have / Has / Should, or asks you to confirm); anything else ("Share why you want to work on-site", "Please explain ...") is drafted instead.
- "Please confirm your City and State" got the city alone. City and state questions now get your application location search term plus your state abbreviation ("New York, NY"), and city questions the city; with no search term, your address city. City dropdowns ("Which city do you reside in?") try the search term first, then your accepted names, then your address city. Street-address forms keep your real address.
- Questions containing "U.S." were split into sentences at "U.S.", so a yes / no question could be misread; dotted abbreviations are now kept together.
- Yes / No options drawn as styled radios whose real radio is hidden from screen readers were skipped; they are filled now, by clicking the styled option and checking that it reads as selected. A click that doesn't register is logged and the question left yellow.
- The floating Autofill button no longer covers a page's own button at the bottom right (Rippling's pinned Apply, Workable's Submit): it moves up to sit just above it, or beside it when there's no room, and moves back down when the page's button is gone.
- Gem question dropdowns showing "Select an option" (sponsorship, working onsite N days a week, whether you've worked there before) were never found. They are now filled like any other question: sponsorship No, onsite from the job location, previous employment from your work history; anything no rule answers is left for you.
- Gem postings: the job location is now read from the posting header ("New York, NY - FiDi"; the neighborhood is set aside), where it had been taken as just "USA", so office questions were left for you.
- "Do you have any employment restrictions (e.g., non-compete, garden leave, or notice period) ...?" got your notice period. It is the employment-restrictions question ("No, I have no employment restrictions."); only questions mainly about notice get the notice period.

## 1.1.2 (2026-11-19)

Fixes for YC Work at a Startup's new Apply dialog.

- YC Work at a Startup: the note to the founder works again with the new Apply dialog. The site changed the dialog's markup, so the extension logged "no apply dialog open" while it was on screen. It now finds the dialog by its role, its note box and its Send button, and still recognizes the older dialog.
- YC Work at a Startup: clicking the floating "Autofill page" button closed the new dialog (it closes on any click outside it), leaving nothing to fill. While the dialog is open, the button now sits inside it, next to Close / Send (never replacing them), and goes back to floating when the dialog closes. On every site, a press on the floating button no longer reaches the page, so it can't close a dialog that way.

## 1.1.1 (2026-11-16)

Hotfix for PDF uploads in Options on older Chrome versions.

- Options: reading a PDF resume or LinkedIn's "Save to PDF" failed on a slightly older Chrome with "Couldn't read text from <file>.pdf (a.toHex is not a function)". The bundled pdf.js is now its legacy build (the same version, 5.7.284, unmodified), which includes polyfills for the newer browser features the standard build calls directly. Extraction is unchanged: both test PDFs give exactly the same text with those features removed from the browser.
- The extension now declares Chrome 118 as its minimum version, the oldest the legacy pdf.js build supports, so the store won't offer it to browsers that can't run it.

## 1.1.0 (2026-11-15)

Setup and profile editing in Options, plus fixes from real applications since 1.0.2. No new permissions.

### New

- Setup guide: the first time Options opens with an empty profile, it walks through the real fields one step at a time: resume and LinkedIn, the Claude API key (optional, with what gets sent), contact info and links, work experience and skills, education and languages, work authorization and fixed answers, self-identification (optional), and a summary of what is filled, partly filled and blank, with a link back to each step. Back / Next / Skip step on each step, Next saves; "Skip setup" ends it, "Walk through setup" restarts it, and closing the tab resumes where you left off.
- PDF text in the browser: a PDF resume and LinkedIn's "Save to PDF" are read by a bundled copy of pdf.js (no network, no remote code), laid out by position (columns, right-aligned dates, wrapped lines, bullets, page footers), and the text goes into Resume text / LinkedIn profile text for you to review. Text you typed yourself is kept unless you choose to replace it.
- Profile from your resume, with review: in the setup guide or with "Suggest fields from my resume". Contact details, links, city / state and skills come from the text itself; with a key, Claude reads work history, education, languages and certifications. Every value must appear in your text (anything else is left out and listed), dates that differ between the resume and LinkedIn are flagged, fields you already filled are never changed ("Replace" is offered), and nothing is saved until you accept it. Work authorization, sponsorship, citizenship, clearance, relocation, pay, start dates and self-identification are never filled this way. A job whose LinkedIn description differs from the resume's offers a toggle between the two (with their lengths, and a warning above 2,000 characters); LinkedIn's Top Skills are suggested separately; certificates, bootcamps and fellowships listed under Education are suggested as certifications (one name, however it is worded); a language given with one overall level fills only the combined level.
- Clear fields: clears the profile, the saved resume and the materials after a confirmation (with "Export backup first"); the API key and learned answers stay unless you tick them. The setup guide starts again afterwards.
- Selective import: importing a backup shows what it holds and lets you choose profile fields, materials, settings and learned answers, and whether to fill only empty fields or replace yours (with a warning listing what would change). Jobs, schools and languages are merged without duplicates, learned answers you deleted or that are never learned are skipped, and the API key is never imported.
- Autosave: during setup every change is saved as you go, so a reload resumes the step with nothing lost; outside setup, "Unsaved changes" shows next to Save and leaving the page asks first.
- Options redesign: light and dark mode; the Resume section split into Resume, LinkedIn and For Claude cards (each upload right above its text); text boxes that grow with their text and show a character count; short labels with the explanation underneath; controls that line up in each row; checkbox text that wraps beside its box; the contact fields work with the browser's address autofill.

### Fixes

- Lever and every other portal: self-identification radios and checkboxes whose options carry a description after the title ("Asian (Not Hispanic or Latino)" followed by "A person having origins in ...") are matched on the title only. The description names other groups, so the race answer used to find no acceptable option and the field was left empty.
## 1.0.2 (2026-11-14)

Fixes from real applications, batched since 1.0.1.

- Greenhouse: "Are you located in San Francisco, New York or London?" is read as three cities, so an address in one of them answers Yes. "City, State" pairs stay together and are judged by the city ("Albany, New York" is not New York City).
- Greenhouse: a question about how you use AI tools no longer counts as an AI-use policy; only a form that prohibits or restricts AI, or requires disclosing it, turns drafts off. The log names the phrase that matched.
- Greenhouse (job-boards UI): the Employment section is filled as repeatable experience entries, matched to your work history by company, title and dates: dates and "Current role" are filled, a missing job is added with "Add another", and the Education section's dates stay in Education.
- Workday and Greenhouse: after "I currently work here" / "Current role" is toggled, the To / End date the form reveals is filled from the matching job; the reverse (your profile says current) ticks the box and drops the end date.
- Workday: sections that render late on a page prefilled by "Use my last application" (the Skills box) are found by a second scan after the panels, and a Skills box that never appears on My Experience is logged instead of silently skipped.
- Ashby: "What is the location where you permanently reside?" and other home-location questions on a type-to-search picker get your application location, like the Location field.
- Ashby: "Current Company" / "Current Job Title" take your most recent job (the one marked current, else the latest end date), never the first entry in your list.
- Ashby: "Which of our office locations would you be open to working from? (Select all that apply)" checks only the office that matches where you live or your office locations; a rule's Yes / No is never handed to the AI mapper as a bare word any more, and a mapper pick that contradicts the rule's meaning is rejected.
- The first log line of every fill, and the popup footer, say which build is running (version, store or unpacked, and the git commit for an unpacked clone).

## 1.0.1 (2026-11-08)

- Store listing resubmitted: the supported portals are named once, in the long description.
- New extension icon.

## 1.0.0 (2026-11-08)

- First Chrome Web Store submission.
