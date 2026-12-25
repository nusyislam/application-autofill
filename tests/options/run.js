// Options-page tests in headless Edge: the real options.html with a chrome.* stub (stub.js, seeded per scenario) and
// a driver (driver.js) that clicks through the setup guide, the PDF uploads and the Clear fields dialog, and reports
// PASS / FAIL lines. Run by tests/run.ps1; by hand:
//
//   node tests/options/run.js                       the working tree
//   node tests/options/run.js --tree <folder>       another tree's options page (e.g. tests/.out/before, HEAD)
//   node tests/options/run.js --only clear          scenarios whose name starts with "clear"
//   node tests/options/run.js --only nav --shots <folder>   also save a dark-theme screenshot of each sized scenario
//
// The page is served over http://127.0.0.1 (a loopback-only server for the test, closed at the end), not file://:
// pdf.js is an ES module, and module scripts don't load from file:// (origin null), while an extension page has a
// real origin. stub.js, driver.js and the fake PDFs always come from this folder. Exit 1 on any FAIL.
const http = require("http");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const here = __dirname;
const repo = path.resolve(here, "..", "..");
const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : null;
};
const tree = path.resolve(arg("--tree") || repo);
const only = arg("--only") || "";
// --dump <pdf under the repo>: print the text pdftext.js extracts from that file (e.g. your own resume saved as
// tests/options/<name>-raw.pdf, git-ignored), nothing else.
const dump = arg("--dump");
const SCENARIOS = dump ? ["dump"] : ["empty", "api-only", "filled", "resume", "skipped", "pdf", "pdf-old", "next", "done", "clear-default", "clear-ticked", "clear-cancel", "clear-export", "reload-setup", "reload-outside", "leave-warns", "prefill-setup", "prefill-nokey", "prefill-existing", "prefill-links", "autofill-outside", "autofill-setup", "import-empty", "import-replace", "import-cancel", "start-date", "travel", "referred", "summary", "apps", "apps-csv", "apps-backup", "apps-empty", "apps-view", "apps-narrow", "nav", "nav-narrow"].filter((s) => s.startsWith(only));
// Window sizes for scenarios that depend on the width (the section navigation: a sidebar at 1280 px, a dropdown at 700).
// These run in real time through the DevTools protocol (runCdp): under --virtual-time-budget headless Edge renders no
// frames, so a smooth scroll never moves and IntersectionObserver never fires after a scroll.
const SIZES = { "apps-view": [1280, 900], "apps-narrow": [700, 900], nav: [1280, 900], "nav-narrow": [700, 900] };
const shots = arg("--shots");
const query = (s) => `s=${encodeURIComponent(s)}` + (s === "dump" ? `&f=${encodeURIComponent(path.relative(repo, path.resolve(dump)).split(path.sep).join("/"))}` : "");
const edge = [path.join(process.env["ProgramFiles(x86)"] || "", "Microsoft/Edge/Application/msedge.exe"), path.join(process.env.ProgramFiles || "", "Microsoft/Edge/Application/msedge.exe")].find((p) => fs.existsSync(p));
if (!edge) {
  console.error("Microsoft Edge not found");
  process.exit(1);
}
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".pdf": "application/pdf", ".css": "text/css", ".json": "application/json", ".png": "image/png" };

// The test page: the tree's options.html with the stub before its first script and the driver after its last.
function testPage() {
  let html = fs.readFileSync(path.join(tree, "options.html"), "utf8");
  html = html.replace(/<script/, '<script src="/tests/options/stub.js"></script>\n<script');
  return html.replace(/<\/body>/, '<script src="/tests/options/driver.js"></script>\n</body>');
}
function serve(req, res) {
  const url = decodeURIComponent(req.url.split("?")[0]);
  if (req.method !== "GET") return res.writeHead(405).end();
  if (url === "/options.html") return res.writeHead(200, { "content-type": "text/html" }).end(testPage());
  const base = url.startsWith("/tests/options/") ? repo : tree;
  const file = path.resolve(base, "." + url);
  if (!file.startsWith(base + path.sep)) return res.writeHead(403).end();
  fs.readFile(file, (err, data) => {
    if (err) return res.writeHead(404).end();
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" }).end(data);
  });
}
const decode = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

function runEdge(url, profileDir, size) {
  return new Promise((resolve) => {
    const p = spawn(edge, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", `--user-data-dir=${profileDir}`, "--virtual-time-budget=60000", "--dump-dom", url]);
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", () => {});
    p.on("close", () => resolve(out));
  });
}

// A sized scenario in real time: Edge with a loopback-only DevTools port (its own throwaway profile), the page loaded
// through the protocol (Node's built-in WebSocket), the report read when the driver writes it (across the scenario's
// reloads), then, with --shots, a screenshot in the dark theme scrolled to Fixed answers (apps-view: Applications). Returns the report as
// "@@BEGIN ... @@END" text, like --dump-dom.
async function runCdp(url, profileDir, [w, h], shotFile, shotAt = "secFixed") {
  fs.rmSync(profileDir, { recursive: true, force: true });
  const p = spawn(edge, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", `--user-data-dir=${profileDir}`, "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-background-timer-throttling", "--disable-features=CalculateNativeWinOcclusion", `--window-size=${w},${h}`, "about:blank"]);
  p.stderr.on("data", () => {});
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let browserWs = null;
  try {
    let port = null;
    for (let i = 0; i < 200 && !port; i++) {
      try { port = fs.readFileSync(path.join(profileDir, "DevToolsActivePort"), "utf8").split(/\r?\n/)[0]; } catch { await sleep(50); }
    }
    if (!port) return "";
    // The launched process isn't always the browser that stays running: close the browser itself at the end.
    browserWs = (await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl;
    const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    const page = targets.find((t) => t.type === "page");
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let id = 0;
    const waiting = new Map();
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (waiting.has(d.id)) { waiting.get(d.id)(d); waiting.delete(d.id); } };
    const send = (method, params = {}) => new Promise((r) => { const n = ++id; waiting.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
    const evaluate = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    await send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await send("Page.navigate", { url });
    let report = "";
    for (let i = 0; i < 1200 && !report; i++) {
      await sleep(100);
      report = (await evaluate("document.getElementById('aaf-report')?.textContent || ''").catch(() => "")) || "";
    }
    if (shotFile && report) {
      await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
      await evaluate(`(async () => { document.getElementById('aaf-report').style.display = 'none'; location.hash = ''; scrollTo(0, 0); AAF_NAV.go('${shotAt}', { push: false, smooth: false }); document.activeElement?.blur(); await new Promise((r) => setTimeout(r, 500)); })()`);
      const shot = await send("Page.captureScreenshot", { format: "png" });
      fs.mkdirSync(path.dirname(shotFile), { recursive: true });
      fs.writeFileSync(shotFile, Buffer.from(shot.result.data, "base64"));
    }
    ws.close();
    return report;
  } finally {
    if (browserWs) {
      await new Promise((r) => {
        const b = new WebSocket(browserWs);
        b.onopen = () => b.send(JSON.stringify({ id: 1, method: "Browser.close" }));
        b.onmessage = b.onclose = b.onerror = () => r();
        setTimeout(r, 3000);
      });
    }
    p.kill();
    for (let i = 0; i < 50; i++) { try { fs.rmSync(profileDir, { recursive: true, force: true }); break; } catch { await sleep(100); } }
  }
}

(async () => {
  const server = http.createServer(serve);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const outDir = path.join(repo, "tests", ".out");
  fs.mkdirSync(outDir, { recursive: true });
  let pass = 0;
  let fail = 0;
  const texts = {}; // the extracted texts (INFO lines) of "pdf" and "pdf-old", compared after the run
  console.log(`Options-page tests (${path.relative(repo, tree) || "working tree"}):`);
  // The virtual-time scenarios don't depend on each other or on real time: four at a time. The real-time ones after them,
  // one by one (they watch real scrolling). Reported in the usual order.
  const doms = {};
  const urlOf = (s) => `http://127.0.0.1:${port}/options.html?${query(s)}`;
  const queue = SCENARIOS.filter((s) => !SIZES[s]);
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let s; (s = queue.shift()); ) doms[s] = await runEdge(urlOf(s), path.join(outDir, `edge-options-${s}`));
  }));
  for (const s of SCENARIOS.filter((x) => SIZES[x])) doms[s] = await runCdp(urlOf(s), path.join(outDir, `edge-options-${s}`), SIZES[s], shots && path.resolve(shots, `options-${s}.png`), s.startsWith("apps-") ? "secApps" : "secFixed");
  for (const s of SCENARIOS) {
    const dom = doms[s];
    const m = dom.match(/@@BEGIN\r?\n([\s\S]*?)\r?\n?@@END/);
    const lines = m ? decode(m[1]).split(/\r?\n/).filter(Boolean) : ["FAIL no report (the page never finished; a script error?)"];
    // A dump holds your own data: printed only, never written to tests/.out.
    if (s !== "dump") fs.writeFileSync(path.join(outDir, `options-${s}.txt`), lines.join("\n") + "\n");
    // INFO lines (the extracted texts) are printed for a dump, or when the scenario failed.
    const failed = lines.some((l) => !l.startsWith("PASS") && !l.startsWith("INFO"));
    if (s === "pdf" || s === "pdf-old") texts[s] = lines.filter((l) => l.startsWith("INFO") && !l.startsWith("INFO removed")).join("\n");
    for (const l of lines) {
      if (l.startsWith("PASS")) pass++;
      else if (!l.startsWith("INFO")) fail++;
      if (!l.startsWith("INFO") || failed || s === "dump") console.log(`  ${s}: ${l}`);
    }
  }
  // An older Chrome (the pdf-old scenario, newer built-ins deleted) must extract exactly the same text from both PDFs.
  if (texts.pdf != null && texts["pdf-old"] != null) {
    const same = texts.pdf === texts["pdf-old"] && /resume text/.test(texts.pdf) && /LinkedIn text/.test(texts.pdf);
    if (same) pass++;
    else fail++;
    console.log(`  pdf-old: ${same ? "PASS" : "FAIL"} both PDFs extract identically with the newer built-ins removed (${texts.pdf.length} / ${texts["pdf-old"].length} characters of INFO text)`);
  }
  server.close();
  console.log(fail ? `Options-page tests: ${fail} failed, ${pass} passed` : `Options-page tests: all ${pass} passed`);
  process.exit(fail ? 1 : 0);
})();
