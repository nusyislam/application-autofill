# Chrome Web Store listing: Application Autofill

Everything the developer dashboard asks for, ready to paste. Assets in this folder: `screenshot-1-fill.png`,
`screenshot-2-options.png`, `screenshot-3-learned.png`, `screenshot-4-setup.png`, `screenshot-5-applications.png` (1280x800) and `promo-small-440x280.png`, rendered from the
fake-data pages in `src/` by `tools/screenshots.ps1`. The package is `dist/application-autofill-<version>.zip`, built by
`node tools/build.js`.

## Store listing

**Name**: Application Autofill

**Short description** (119 characters, the same as the manifest's):

> Fills job application forms from a profile you keep on your device. Outlines every answer for review and never submits.

**Category**: Productivity (Workflow & Planning). **Language**: English.

**Long description**:

> Application Autofill fills job application forms from a profile you keep in the extension's Options page: contact details, work experience, education, links, your resume, and your fixed answers to the questions most applications ask (work authorization, sponsorship, relocation, willingness to travel for work, clearance, how you heard about the job, and more). Pay and other questions that are yours alone are always left for you; start-date questions are answered only from the earliest start date you set, if you set one.
>
> Getting started: the first time you open Options, a short guide walks you through your profile one step at a time. Upload your resume (and, if you like, LinkedIn's "Save to PDF"): the text is read right in your browser, and the extension suggests your contact details, links and skills from it. With your own API key, Claude also suggests your work history, education and languages. Every suggestion is outlined until you accept it, anything not found in your own text is left out, and nothing you already entered is changed. Work authorization, pay, start dates and self-identification are never filled this way.
>
> It works on the most common applicant tracking systems, including forms embedded on a company's own careers site.
>
> How it decides
>
> 1. Your profile and a set of rules answer first. A rule either answers from your Options or leaves the field for you and says why.
>
> 2. Answers you give yourself to a skipped question (or when you submit) are saved, in any kind of field, wait for your review in Options, and are reused later. Questions that name a company are reused only for that company.
>
> An older resume already attached to an application is replaced with the one in your Options, once per application.
>
> 3. Optional: with your own Anthropic API key, questions no rule answers are sent to Claude, and open-ended questions ("Why this company?") get a short first-person draft from your own materials, outlined for you to edit.
>
> Every field it touches is outlined for review: blue means double-check it, yellow means it needs you, and red marks a question about using AI on the application, which you answer yourself. The extension never clicks Submit, Next or Save.
>
> Keep track of your applications: each job you fill is listed in Options with its company, role, link, dates and status. It is marked submitted when the page confirms it or when you say so, and one click undoes that. Search, filter, add notes, and export or import a CSV. The list stays in your browser and is never sent anywhere.
>
> Some questions are never answered by AI: legal attestations, EEO and demographic questions (only your Options answers fill them), compensation, start dates, relationships and conflicts of interest, accommodation requests, and AI-usage disclosures.
>
> Privacy: your profile, key, resume, learned answers and applications list stay in your browser's local storage. The only data that leaves your device goes to the Anthropic API, with your key, when you turn Claude on. No analytics, no tracking, no server of ours.
>
> Not affiliated with any job portal or with Anthropic. Always review before you submit.

**Website / support URL**: https://github.com/nusyislam/application-autofill (issues: https://github.com/nusyislam/application-autofill/issues)

**Privacy policy URL**: https://github.com/nusyislam/application-autofill/blob/main/PRIVACY.md

**Screenshots** (1280x800):
1. `screenshot-1-fill.png`: A filled application: plain profile fields, blue outlines on rule answers and the draft, yellow on the pay question, red on the AI-usage question, and the Done summary.
2. `screenshot-2-options.png`: The Options page where the profile lives: short labels with help text under them (fake data).
3. `screenshot-3-learned.png`: Learned answers waiting for review, each tagged with its category and the company it is scoped to.
4. `screenshot-4-setup.png`: The setup guide, with contact details suggested from the resume and outlined until accepted.
5. `screenshot-5-applications.png`: The applications tracker: each filled job with its link, dates, status and notes, searchable and exportable as CSV (fake data).

**Small promo tile** (440x280): `promo-small-440x280.png`.

## Privacy practices tab

**Single purpose description**:

> Fills job application forms on supported job portals (Workday, Greenhouse, Ashby, Lever, Gem, iCIMS, Rippling, Workable, YC Work at a Startup) from a profile the user maintains in the extension's Options page, and outlines every field it filled for the user to review before they submit. It keeps a local list of the applications the user filled, with their status, so the user can follow them up.

**Permission justifications**:

| Permission | Justification |
| --- | --- |
| `storage` | Keeps the user's profile, settings, resume file, learned answers, the list of applications they filled (company, role, job URL, portal, dates, status, notes), the ids of jobs they un-marked with Undo, and small caches in `chrome.storage.local` on the device. A "Marked submitted" message still to be shown in a tab is held for up to 2 minutes in `chrome.storage.session` (memory only). There is no server. |
| `unlimitedStorage` | The resume file is stored as a data URL (a PDF or Word file of several MB), next to pasted resume and LinkedIn text; together they can exceed the default `chrome.storage.local` quota. |
| `activeTab` | Filling from the toolbar popup or the keyboard shortcut (Alt+Shift+F) on a form embedded in a company's own careers site: the form is an iframe from a supported portal, but the top page is the company's site, which the extension has no host permission for. activeTab lets it inject only the extension's own small messages (the progress panel, the "Done" summary and the "Marked submitted" message) into that top frame, after the user's gesture. |
| `scripting` | Two uses: injecting the extension's own content scripts into a supported portal tab that was already open when the extension was installed or updated (so the user does not have to reload), and injecting the progress panel, "Done" summary and "Marked submitted" message functions into the top frame of an embedded form (see activeTab). Only files packaged in the extension are injected; never remote code. |
| `notifications` | An optional desktop notification ("Done on <site>. N need you.") when the fill finishes while the user is on another tab or window. Off in Options with one checkbox. |
| Host permissions, job portals (`*.myworkdayjobs.com`, `*.myworkday.com`, `*.myworkdaysite.com`, `boards.greenhouse.io`, `job-boards.greenhouse.io` and their `.eu.` variants, `jobs.ashbyhq.com`, `jobs.lever.co`, `jobs.eu.lever.co`, `jobs.gem.com`, `*.icims.com`, `ats.rippling.com`, `apply.workable.com`, `workatastartup.com`, `www.ycombinator.com/companies/*`) | The sites the extension fills forms on; the content scripts run there and read the form and the job posting. Wildcard subdomains are needed because each employer has its own Workday (`<tenant>.wd5.myworkdayjobs.com`) and iCIMS (`careers-<tenant>.icims.com`) host. No other sites. `apply.workable.com` (new in 1.2.0): Workable's hosted application forms. The content scripts run only on that host, read the form and the job header already on the page, and make no network requests of their own there (no job-board API is called). |
| Host permission `api.anthropic.com` | The one network endpoint the extension calls: Anthropic's Messages API, from the background service worker, with the user's own key, when the user has turned Claude on. |
| Remote code | **No.** All code is packaged. The extension uses no `eval`, loads no remote scripts, and treats Claude's replies as data (JSON answers), never as code. |

**Data usage** (what the extension collects or uses):

- [x] **Personally identifiable information**: name, email, phone, address, work and education history, links, the user's own answers to application questions. Entered by the user in Options; stored locally; a text summary is sent to the Anthropic API when the user has turned Claude on and a page has questions no rule answers; the resume and LinkedIn text the user added is also sent when the user asks Options to fill the profile from it (setup prefill).
- [x] **Authentication information**: the user's own Anthropic API key, stored locally and sent only to api.anthropic.com as the request header.
- [x] **Website content**: the labels, options and job description of the application page being filled, sent to the Anthropic API for the questions no rule answers (and only then). Not used by setup prefill, which reads only the user's own resume and LinkedIn text.
- [ ] Health information
- [ ] Financial and payment information (compensation questions are never filled or sent)
- [ ] Personal communications
- [ ] Location (the home address is part of the profile above; the extension reads no device location)
- [x] **Web history** (new with the application tracker): the address of each job page the user fills, with the role, company and dates, listed under Applications in Options. Stored locally and never transmitted. No other page the user visits is recorded. Ticked because Google's user data FAQ counts URLs as web browsing activity and asks for disclosure even when data is only stored locally.
- [ ] User activity (the extension records which fields it filled, in the tab's session storage, to avoid overwriting the user's edits, and that the user clicked the form's submit button, to mark the application submitted once the page confirms it; nothing leaves the device)

**Certifications** (all three):
- [x] I do not sell or transfer user data to third parties, outside of the approved use cases.
- [x] I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- [x] I do not use or transfer user data to determine creditworthiness or for lending purposes.

## Notes for the reviewer

- The AI part is optional and needs the user's own Anthropic API key (Options, "Claude API"). Without a key the rules still fill everything they can and the rest is outlined yellow.
- To test: open a public posting on any supported portal (for example a job-boards.greenhouse.io posting), fill the profile in Options, then click the floating "Autofill page" button, the popup's "Fill this page", or press Alt+Shift+F. The extension outlines what it filled and never clicks Submit, Next or Save.
- The background service worker makes one kind of network request: `https://api.anthropic.com/v1/messages` (host permission `api.anthropic.com`). The content scripts read the job posting's location and description from the portal they run on: the posting page (same origin) and, on Greenhouse and Lever, the portal's public, CORS-enabled job-board API (`boards-api.greenhouse.io/v1/boards/<board>/jobs/<id>`, `api.lever.co/v0/postings/<company>/<id>` or `api.eu.lever.co`). Those public APIs allow cross-origin reads, so no host permission is needed for them, and the requests carry no user data; a failed read just leaves the location unknown.
- The test pages and screenshots use fake data and fictional companies.
