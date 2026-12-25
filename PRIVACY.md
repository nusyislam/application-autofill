# Privacy policy: Application Autofill

Last updated: 2026-12-25. Applies to the Chrome extension "Application Autofill" (the "extension"), published from
https://github.com/nusyislam/application-autofill.

## Summary

- Everything you enter is stored on your own device, in the extension's local browser storage. There is no account,
  no server run by the developer, no sync, no analytics, no advertising, no crash reporting and no telemetry.
- The only data that ever leaves your device goes to Anthropic's API (api.anthropic.com), with the API key you paste
  into Options, and only when you have turned "Use Claude" on. What is sent is described below.
- Your data is never sold, rented, shared or transferred to the developer or to anyone else.
- You can delete everything at any time by removing the extension, or piece by piece in Options.

## What the extension stores, and where

All of it lives in `chrome.storage.local` for this extension, on the device where you installed it. Chrome does not sync
this storage area, and the developer has no access to it.

| Data | What it is | Why |
| --- | --- | --- |
| Profile | Name, email, phone, address, links (LinkedIn, GitHub, website), work experience, education, languages, skills, the answers you set for fixed questions (work authorization, sponsorship, relocation, clearance, travel, government / military history and so on), optional self-identification answers (gender, race, veteran status, disability, orientation, pronouns, birth month and year), resume text, LinkedIn profile text, extra notes, projects to highlight. | To fill application forms. |
| Anthropic API key | The key you paste into Options. | To call Anthropic's API on your behalf. It is sent only to api.anthropic.com, as the `x-api-key` header. Backups exported from Options leave it out. |
| Resume file | The file you choose in Options, stored as a data URL. | To upload it into resume fields. |
| Settings | Toggles (use Claude, learn, drafts, notification), the confidence threshold, model names. | Behaviour. |
| Learned answers | Questions you answered yourself on an application page and the answer you gave, with the company a question names; entries you delete stay in "Recently deleted" for 30 days, then disappear. | To reuse your own answer when the same question comes up again. Whole categories are never learned (pay, availability, EEO, attestations, passwords, dates, AI-usage questions; see Options). |
| Applications list | One entry per job you fill: company, role title, the job page's address, the portal, the dates you first and last filled it and submitted it, a status (filled, submitted, interviewing, rejected, offer) and any notes you write. Entries you delete stay in "Recently deleted" for 30 days, then disappear. Jobs you took back with Undo are also noted by their job id (the newest 500), so the same page does not mark them again. | To show you, in Options, which jobs you applied to and where each one stands. It is stored only in your browser and never transmitted: not to the developer, not to Anthropic, not to the portal. |
| Caches | The category a question was sorted into (question text only, never your answer); skills a Workday site's list did not have (kept 7 days); for iCIMS jobs where the extension replaced an older resume, the job's id and the resume's file name (the newest 500). | So the same question is handled the same way on a rerun, without another API call, and a resume is replaced only once per job. |
| Per-tab notes | In the tab's `sessionStorage`: which fields the extension filled on that page and which drafts it used, so a rerun does not overwrite your edits; the job this tab is on, and that you clicked its submit button, so the applications list can tell when the portal confirms it. In the extension's own in-memory session storage: the "Marked submitted" message a tab still has to show (company, role). | Cleared when the tab closes; the message once shown, or when Chrome closes. |

The extension reads the application page it is filling (field labels, options, the job's title, location and
description) to decide what to fill, and, after you click a submit button, whether the page confirms the application.
The only page addresses it keeps are those of the jobs you fill (the applications list above), without their tracking
parameters. It does not record any other browsing, and it runs only on the job-portal sites listed in its manifest.

Files you export from Options (a JSON backup, which includes the applications list, or a CSV of your applications) are
saved where you choose on your computer; the extension does not send them anywhere.

## What is sent, and where

Nothing is sent anywhere unless "Use Claude" is on and an API key is set. Then, only for questions no built-in rule
could answer and for a setup prefill you start, the extension calls `https://api.anthropic.com/v1/messages` directly from your browser with your key.
There is no intermediary: the developer runs no server and never sees these requests.

What a request can contain:

- The text of the unanswered questions on the page, their options, the page title or company name, and the job
  description (page content, marked as data so that instructions hidden in a page are not followed).
- A text summary of your profile (name, location, education, work history, skills, fixed answers), and, for drafts of
  open-ended answers, your resume text, LinkedIn profile text, extra notes and projects to highlight.
- For "Do you have experience with X?" questions: the question and the same materials, so the model can quote them.
- For setup prefill (Options: the setup guide after the API key step, or "Suggest fields from my resume"): your resume text and LinkedIn profile text, the same materials drafts use, to turn them into work history, education, languages and certifications that you review and accept before anything is saved. Contact details, links and skills are read from the text in your browser, without a request.
- For the learning classifier: the question text only, never your answer.
- For option mapping: the question's options and the preferences you checked in Options.

Some questions are never sent, whatever the settings: legal attestations and signatures, EEO / demographic questions,
compensation, start date and availability, notice period, relationships and conflicts of interest, accommodation
requests, questions about using AI or tools on the application, and any field the extension treats as sensitive
(passwords, social security numbers, dates of birth, bank and card numbers, licence and passport numbers). The resume
file itself is never sent, and neither is anything from your applications list.

How Anthropic handles API inputs is governed by Anthropic's own terms and privacy policy for API users
(https://www.anthropic.com/legal/privacy), under the account that owns your key. You can revoke the key at any time in
your Anthropic console.

The extension also reads the job posting from the portal you are on (the posting page, or on Greenhouse and Lever
the portal's public job-board API: boards-api.greenhouse.io, api.lever.co / api.eu.lever.co) to learn the job's
location and description. These requests are made by the page's content script to the portal itself, carry none of
your data, and happen only when a question on the page needs the job's location or when there are drafts to write.

## What the extension does not do

- No analytics, usage statistics, telemetry, error reporting or tracking of any kind.
- No data is sent to the developer or to any third party other than Anthropic, at your instruction, as described above.
- No selling, renting, sharing or transferring of user data; no use for advertising, credit, lending or any purpose
  other than filling the application in front of you and keeping your own list of the applications you filled.
- It never submits an application, clicks Next / Continue / Save, or navigates a page. You review and submit.

## Chrome Web Store user data policy and Limited Use

The extension's use of user data complies with the Chrome Web Store User Data Policy, including its Limited Use
requirements:

- User data is used only to provide the single purpose the extension describes: filling job application forms from
  the profile you maintain, and keeping track of those applications for you.
- User data is transferred only to the AI provider you configured (Anthropic), to answer questions on the page in front
  of you; otherwise only if required for security purposes or to comply with applicable law.
- User data is never used or transferred for advertising, for determining creditworthiness or for lending purposes.
- No human reads your data: the developer has no access to it.

## How to delete everything

- **All of it**: open `chrome://extensions` and remove the extension. Chrome deletes the extension's `chrome.storage.local`
  (profile, key, resume file, learned answers, caches) with it. Export a backup from Options first if you want one.
- **The API key**: clear the "API key" field in Options and Save.
- **The resume file**: choose a different file in Options, or remove the extension.
- **Your profile and materials**: "Clear fields" at the bottom of Options removes the profile, the resume file and the materials; tick its boxes to also remove the API key and the learned answers.
- **Learned answers**: delete single entries, or "Clear all"; both move entries to "Recently deleted", where "Delete
  permanently" removes them at once (otherwise after 30 days).
- **Applications list**: delete single entries, or "Delete all", in Options, Applications; both move entries to
  "Recently deleted", where "Delete permanently" removes them at once (otherwise after 30 days). "Clear fields" leaves
  this list alone.
- **Data held by Anthropic**: subject to Anthropic's retention policy for API usage under your own account; manage it
  from your Anthropic console.

## Changes and contact

Changes to this policy are published in this file in the repository, with the date above. Questions and reports:
open an issue at https://github.com/nusyislam/application-autofill/issues.
