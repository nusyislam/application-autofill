# Before/after regression check for the content scripts, in headless Edge.
#
#   powershell -ExecutionPolicy Bypass -File tests\run.ps1                 # compare the last commit (HEAD) vs working tree
#   powershell -ExecutionPolicy Bypass -File tests\run.ps1 -Before HEAD~1 # compare against another commit or tag
#   powershell -ExecutionPolicy Bypass -File tests\run.ps1 -Only greenhouse # only fixtures starting with "greenhouse"
#   ... -Only ashby -Out tests\.out\p-ashby     # its own output folder, so several subsets can run at the same time
#
# Each tests/fixtures/<adapter>-<name>.html is a fake portal page with a stubbed `chrome` API (profile in
# chrome.storage, canned Claude answers) and a <!--SCRIPTS--> placeholder. The runner fills the placeholder
# with that tree's content scripts in manifest order (the content_scripts entry containing
# adapters/<adapter>.js), forces the adapter's detect() to true (file:// has no portal hostname), runs a
# fill, and reads back the page's report: stats, every [autofill] log line, each field's final value and
# outline. Timings ("N ms") are masked before diffing. A fixture whose adapter doesn't exist in the
# "before" tree is run on the working tree only and printed.

param([string]$Before = "HEAD", [string]$Only = "", [string]$Out = "", [int]$BudgetMs = 1800000)

$ErrorActionPreference = "Stop"
$repo = Split-Path $PSScriptRoot -Parent
if (-not $Out) { $Out = Join-Path $PSScriptRoot ".out" } elseif (-not [IO.Path]::IsPathRooted($Out)) { $Out = Join-Path $repo $Out }
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edge) { throw "Microsoft Edge not found" }

# Privacy check: no file in the working tree may hold your personal data (tests/privacy-check.js: every tracked file
# plus untracked, not ignored ones, against the strings in tests\private-patterns.txt, git-ignored; a hit is reported by
# file, line and pattern number, never the text). A hit stops the run. The pre-commit hook (tests/hooks/pre-commit)
# runs the same check on the staged content.
& node (Join-Path $PSScriptRoot "privacy-check.js")
if ($LASTEXITCODE -ne 0) { exit 1 }

Remove-Item -Recurse -Force $out -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force "$out\before" | Out-Null
# Export the "before" tree (tar ships with Windows 10+).
git -C $repo archive --format=tar -o "$out\before.tar" $Before
if ($LASTEXITCODE) { throw "git archive $Before failed" }
tar -xf "$out\before.tar" -C "$out\before"

function FileUrl($path) { "file:///" + (($path -replace '\\', '/') -replace ' ', '%20') }

function Build-Page($fixture, $tree, $adapter, $dest) {
  $manifest = Get-Content (Join-Path $tree "manifest.json") -Raw | ConvertFrom-Json
  $entry = $manifest.content_scripts | Where-Object { $_.js -contains "adapters/$adapter.js" } | Select-Object -First 1
  if (-not $entry) { return $false }
  $tags = foreach ($js in $entry.js) {
    if ($js -eq "shared/main.js") { "<script>for (const a of Object.values(AAF.adapters)) a.detect = () => true; // file:// has no portal hostname</script>" }
    "<script src=""$(FileUrl (Join-Path $tree $js))""></script>"
  }
  $html = [IO.File]::ReadAllText($fixture).Replace("<!--SCRIPTS-->", ($tags -join "`n"))
  # <!--BACKGROUND-->: this tree's real background.js, run in a function scope with its own chrome stub (the page's
  # storage, its message listeners collected, everything else a no-op), so a fixture's LEARN_SAVE goes through the real
  # save path (classifier, merge into `learned`, pending). Only Claude's HTTP call is the fixture's (window.__bgFetch).
  # learnrules.js / donetoast.js are already loaded as content scripts. window.__bgSend(msg) delivers a message;
  # window.__bgLogs holds the worker's console lines.
  if ($html.Contains("<!--BACKGROUND-->")) {
    $bg = [IO.File]::ReadAllText((Join-Path $tree "background.js"))
    $pre = @'
<script>
(function () {
  const bgLog = (...a) => (window.__bgLogs ||= []).push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "));
  const console = { log: bgLog, warn: bgLog, error: bgLog, info: bgLog };
  const listeners = [];
  const any = () => new Proxy(function () {}, { get: (t, k) => (k === "then" ? undefined : any()), apply: () => Promise.resolve(undefined) });
  const loose = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : any()) });
  // chrome.storage.session outlives the page (a fixture may reload itself), as in the browser. A fixture with an iframe
  // may set window.__bgSender (the frame's messages) and window.__bgChrome ({ tabs, scripting }).
  const session = {
    get: async (k) => { const v = JSON.parse(sessionStorage.getItem("t-session") || "{}"); return k in v ? { [k]: v[k] } : {}; },
    set: async (o) => sessionStorage.setItem("t-session", JSON.stringify({ ...JSON.parse(sessionStorage.getItem("t-session") || "{}"), ...o })),
  };
  const chrome = loose({ ...window.__bgChrome, storage: { ...window.chrome.storage, session }, runtime: loose({ onMessage: { addListener: (fn) => listeners.push(fn) }, getManifest: () => ({ version: "test" }), getURL: (x) => x }) });
  // A fixture without its own __bgFetch keeps its CLASSIFY_LEARN stub: the learning classifier's HTTP call is answered
  // from it (questions in, { categories: { question: category } } or { error } out), anything else fails.
  const viaStub = async (url, opts) => {
    const body = JSON.parse(opts.body);
    const m = String(body.messages[0].content).match(/<page_data name="questions">\n([\s\S]*?)\n<\/page_data>/);
    const qs = m ? JSON.parse(m[1]) : null;
    const r = qs && (await window.chrome.runtime.sendMessage({ type: "CLASSIFY_LEARN", questions: qs.map((q) => q.question) }));
    if (!r || r.error || !r.categories) throw new Error((r && r.error) || "no classifier stub in this fixture");
    const text = JSON.stringify(qs.map((q) => ({ id: q.id, category: r.categories[q.question] || "general" })));
    return { ok: true, status: 200, json: async () => ({ model: "stub-haiku", stop_reason: "end_turn", content: [{ type: "text", text }] }) };
  };
  const fetch = (...a) => (window.__bgFetch || viaStub)(...a);
  const importScripts = () => {};
  // Headless virtual time runs on while a real lock is being granted: the tracker's own queue instead.
  Object.defineProperty(navigator, "locks", { value: undefined, configurable: true });
  // LEARN_SAVE and the application tracker's messages always go to this background, whatever the fixture's own
  // sendMessage stub does with them.
  const pageSend = window.chrome.runtime.sendMessage;
  window.chrome.runtime.sendMessage = (msg, ...rest) => (msg && /^(LEARN_SAVE|TRACK_[A-Z]+)$/.test(msg.type) ? window.__bgSend(msg) : pageSend(msg, ...rest));
  window.__bgSend = (msg) => new Promise((res) => {
    let done = false;
    const reply = (r) => { if (!done) { done = true; res(r); } };
    let waiting = false;
    for (const fn of listeners) if (fn(msg, window.__bgSender || { tab: { id: 1 }, frameId: 0 }, reply) === true) waiting = true;
    if (!waiting) setTimeout(() => reply(undefined), 0);
  });
'@
    $html = $html.Replace("<!--BACKGROUND-->", $pre + "`n" + $bg + "`n})();`n</script>")
  }
  [IO.File]::WriteAllText($dest, $html)
  return $true
}

function Run-Page($page, $profileDir) {
  # Edge's own stderr chatter (sync / network errors) must not stop the run: under "Stop", Windows
  # PowerShell 5.1 turns a native command's stderr line into a terminating error, even with 2>$null.
  $prev = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  $dom = & $edge --headless=new --disable-gpu --no-first-run --no-default-browser-check --allow-file-access-from-files "--user-data-dir=$profileDir" "--virtual-time-budget=$BudgetMs" --dump-dom (FileUrl $page) 2>$null | Out-String
  $ErrorActionPreference = $prev
  $m = [regex]::Match($dom, '@@BEGIN\r?\n([\s\S]*?)\r?\n@@END')
  if ($m.Success) { [System.Net.WebUtility]::HtmlDecode($m.Groups[1].Value) } else { "NO OUTPUT (page never reported; check for a script error)" }
}

$mask = { param($t) ($t -replace '\d+ ms', 'N ms') -split "\r?\n" }
$failed = 0
foreach ($fx in Get-ChildItem (Join-Path $PSScriptRoot "fixtures") -Filter *.html | Where-Object { $_.Name -like "$Only*" -and $_.Name -notlike "*-raw.html" }) {
  $adapter = $fx.BaseName.Split("-")[0]
  $name = $fx.BaseName
  $results = @{}
  foreach ($side in "before", "after") {
    $tree = if ($side -eq "before") { "$out\before" } else { $repo }
    $page = "$out\$name.$side.html"
    if (Build-Page $fx.FullName $tree $adapter $page) {
      $results[$side] = Run-Page $page "$out\edge-$name-$side"
      [IO.File]::WriteAllText("$out\$name.$side.txt", $results[$side])
    }
  }
  $errs = @(($results["after"] -split "\r?\n") | Where-Object { $_ -match "^ERR|^NO OUTPUT" })
  if (-not $results.ContainsKey("before")) {
    Write-Host "===== $name : new (no '$adapter' adapter in $Before), working tree output:" -ForegroundColor Cyan
    $results["after"]
  } else {
    $diff = Compare-Object (& $mask $results["before"]) (& $mask $results["after"]) -SyncWindow 0
    if ($diff) {
      $failed++
      Write-Host "===== $name : DIFFERS from $Before" -ForegroundColor Yellow
      $diff | Format-Table -AutoSize -Wrap | Out-String -Width 220
    } else {
      Write-Host "===== $name : identical to $Before ($((& $mask $results['after']).Count) lines)" -ForegroundColor Green
    }
  }
  if ($errs.Count) { $failed++; Write-Host "  script errors:" -ForegroundColor Red; $errs }
}
if ($failed) { Write-Host "$failed fixture(s) differ or errored" -ForegroundColor Yellow } else { Write-Host "all fixtures OK" -ForegroundColor Green }

# background.js request bodies (tests\bg-request.js, Node): no sampling parameters (temperature / top_p / top_k) on any
# Claude call, and an HTTP 400 reported as a rejected request. A failure fails the run (exit 1).
& node (Join-Path $PSScriptRoot "bg-request.js")
if ($LASTEXITCODE -ne 0) { Write-Host "background request check failed" -ForegroundColor Red; exit 1 }

# The application tracker's rules (tests\track-rules.js, Node): the same job across addresses, confirmation wordings, CSV.
& node (Join-Path $PSScriptRoot "track-rules.js") | Where-Object { $_ -notmatch "^ok" }
if ($LASTEXITCODE -ne 0) { Write-Host "tracker rules check failed" -ForegroundColor Red; exit 1 }

# The Options page (tests\options\run.js, Node + headless Edge over a loopback-only server): the setup guide, PDF text
# extraction with the bundled pdf.js, Next saving, and the Clear fields dialog. A failure fails the run (exit 1).
# Skipped with -Only (a fixture subset).
if (-not $Only) {
  & node (Join-Path $PSScriptRoot "options\run.js")
  if ($LASTEXITCODE -ne 0) { Write-Host "Options-page tests failed" -ForegroundColor Red; exit 1 }
}

# The regression corpus: tests\expected.txt holds, for every real-page failure, the answer the field must end with.
# One per line: <fixture> :: <start of its FIELD line> => <text that line must contain> ("#" starts a comment). Checked
# against the working tree's output; any miss fails the run (exit 1), unlike before / after differences.
$expFile = Join-Path $PSScriptRoot "expected.txt"
if (Test-Path $expFile) {
  $expFailed = 0
  $expChecked = 0
  foreach ($line in [IO.File]::ReadAllLines($expFile)) {
    if (-not $line.Trim() -or $line.TrimStart().StartsWith("#")) { continue }
    $m = [regex]::Match($line, '^\s*(\S+)\s*::\s*(.+?)\s*=>\s*(.+?)\s*$')
    if (-not $m.Success) { Write-Host "expected.txt: can't read `"$line`"" -ForegroundColor Yellow; continue }
    $fxName = $m.Groups[1].Value
    if ($Only -and -not $fxName.StartsWith($Only)) { continue }
    $start = $m.Groups[2].Value
    $want = $m.Groups[3].Value
    $expChecked++
    $file = "$out\$fxName.after.txt"
    if (-not (Test-Path $file)) { $expFailed++; Write-Host "EXPECT FAIL $fxName : the fixture didn't run" -ForegroundColor Red; continue }
    # "!LOG => <text>": no log line may contain the text (a question that must be answered, never "left for you").
    if ($start -eq "!LOG") {
      $bad = [IO.File]::ReadAllLines($file) | Where-Object { $_.StartsWith("LOG ") -and $_.Contains($want) } | Select-Object -First 1
      if ($bad) { $expFailed++; Write-Host "EXPECT FAIL $fxName :: no log line with `"$want`"" -ForegroundColor Red; Write-Host "   got: $bad" }
      continue
    }
    $hit =[IO.File]::ReadAllLines($file) | Where-Object { $_.StartsWith("FIELD $start") } | Select-Object -First 1
    if (-not $hit -or -not $hit.Contains($want)) {
      $expFailed++
      Write-Host "EXPECT FAIL $fxName :: $start => $want" -ForegroundColor Red
      Write-Host "   got: $(if ($hit) { $hit } else { '(no such field)' })"
    }
  }
  if ($expFailed) {
    Write-Host "regression corpus: $expFailed of $expChecked expected answers wrong" -ForegroundColor Red
    exit 1
  }
  Write-Host "regression corpus: all $expChecked expected answers OK" -ForegroundColor Green
}
