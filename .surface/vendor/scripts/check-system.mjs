#!/usr/bin/env node
/*
 * Checks a host that carries the VERIFRAX system kit.
 *
 *   node .surface/vendor/scripts/check-system.mjs --no-browser        the files, as they are in this checkout
 *   node .surface/vendor/scripts/check-system.mjs                     the files, and the page in a browser when one is installed
 *   node .surface/vendor/scripts/check-system.mjs --require-browser   fail when the browser part cannot run
 *
 * A path may follow the flags; without one the current directory is the host repository.
 *
 * What it holds a host to:
 *   1. the kit on the host is byte for byte the kit VERIFRAX-SURFACE publishes, and the world inside it is the pinned one
 *   2. the records the instrument reads are byte copies of files of the host's own repository
 *   3. the page carries the shared skeleton, one module, one policy, and runs nothing from anywhere else
 *   4. in a browser: the world fills the window with no frame, the page floats in it, the system and the paid layer
 *      are read from the signed snapshot, and the instrument stays usable without WebGL and without the snapshot
 *   5. the commercial words: the page opens with what a reader gets and keeps what the host is and is not below its
 *      instrument; how to start is the one offer, word for word, with no amount of money; the paid first step is named
 *      once under a result the visitor asked for, and nothing about the visit is stored
 * A host adds what only it can know, its own function, in scripts/check-host.mjs.
 */
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { readFile, readdir, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { extname, join, normalize, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const root = resolve(args.find((a) => !a.startsWith("--")) || process.cwd());

let passed = 0;
const failures = [];
/* An amount of money, however it is written. Nothing commercial on a host may match it. */
const MONEY = /[€$£¥]|\b(EUR|USD|GBP|CHF)\b|\b\d{1,3}(?:[.,]\d{3})+\b|\b\d{4,}\b/;

function ok(name, condition, detail = "") {
  if (condition) passed += 1;
  else failures.push(detail ? `${name} (${detail})` : name);
}
const section = (title) => process.stdout.write(`\n${title}\n`);
const bytes = (path) => readFile(join(root, path));
const text = (path) => readFile(join(root, path), "utf8");
const json = async (path) => JSON.parse(await text(path));
const exists = (path) => stat(join(root, path)).then(() => true, () => false);
const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const KIT = "assets/system";
const WORLD = ["assets/proof.js", "assets/gate.js", "assets/layout.js", "assets/scene.js", "vendor/three.module.min.js"];
const DATA = ["verifrax-observatory.json", "projection-receipt.json", "projection-ledger.json", "projection-attestation.json", "projection-public-key.json"];
const PRELOAD = ["system.js", ...WORLD].map((f) => `${KIT}/${f}`);
const IDS = ["instrument", "system", "instrument-in", "instrument-title", "instrument-lead", "instrument-controls", "progress-bar", "instrument-error",
  "window", "instrument-out", "result-title", "result-empty", "result", "paid", "audit", "gate-summary", "gate-checks", "key-fingerprint", "snapshot-line",
  "stage", "plan", "labels", "mode", "mode-text", "inspector", "inspector-close", "inspector-kind", "inspector-name", "inspector-text", "inspector-actions"];
const policyFor = (connect) => `default-src 'none'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data: blob:; connect-src ${connect}; base-uri 'none'; form-action 'none'`;

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(join(root, dir), { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await walk(path));
    else out.push(path.split(sep).join("/"));
  }
  return out;
}

async function checkFiles() {
  section("1. The kit on this host is the published kit");
  const manifest = await json(`${KIT}/MANIFEST.json`);
  ok("the kit names where it comes from", manifest.schema === "verifrax.system-kit.v1" && manifest.source_repository === "Verifrax/VERIFRAX-SURFACE");
  const listed = new Map(manifest.files.map((f) => [f.path, f]));
  const present = (await walk(KIT)).map((p) => p.slice(KIT.length + 1)).filter((p) => p !== "MANIFEST.json").sort();
  ok("the kit holds exactly the files its manifest lists", same(present, [...listed.keys()].sort()), `${present.length} present, ${listed.size} listed`);
  let drift = [];
  for (const [path, entry] of listed) {
    const data = await bytes(`${KIT}/${path}`).catch(() => null);
    if (!data || sha256(data) !== entry.sha256 || data.length !== entry.bytes) drift.push(path);
  }
  ok("every kit file is byte for byte the published one", drift.length === 0, drift.join(", "));
  const vendored = await json(`${KIT}/VENDORED.json`);
  ok("the world in the kit is pinned to one commit of the root", vendored.source_repository === "Verifrax/VERIFRAX-WWW" && /^[0-9a-f]{40}$/.test(vendored.source_commit));
  drift = [];
  for (const entry of vendored.files) {
    const data = await bytes(`${KIT}/${entry.path}`).catch(() => null);
    if (!data || sha256(data) !== entry.sha256) drift.push(entry.path);
  }
  ok("every world file is byte for byte the pinned one", drift.length === 0, drift.join(", "));
  ok("the pin covers the world, the signed snapshot and the offer", [...WORLD, ...DATA.map((f) => `data/${f}`), "offer.json"].every((f) => vendored.files.some((x) => x.path === f)));
  const offerText = await text(`${KIT}/offer.json`);
  const offer = JSON.parse(offerText);
  const snapshot = await json(`${KIT}/data/verifrax-observatory.json`);
  const paidLayers = (snapshot.enterprise_products || []).filter((p) => p.paid_layer).map((p) => p.id).sort();
  ok("the offer is the root's, says it is commercial wording, and names no amount of money",
    offer.schema === "verifrax.offer.v1" && /not part of the signed projection/.test(offer.boundary || "") && !MONEY.test(offerText), (MONEY.exec(offerText) || [""])[0]);
  ok("the offer describes exactly the paid layers of the signed snapshot, and starts with something free",
    same((offer.layers || []).map((l) => l.id).sort(), paidLayers) && same([...((offer.full_system || {}).includes || [])].sort(), paidLayers) && (offer.steps || [])[0].id === "free" && Boolean(offer.pilot && offer.pilot.id));
  const pinned = (await text(".surface/SURFACE_SHA")).trim();
  ok("the host records which commit of the surface it vendors", /^[0-9a-f]{40}$/.test(pinned), pinned);
  const sync = await text("scripts/sync-surface.sh");
  ok("the host's sync script brings the kit with the rest of the surface", sync.includes('rsync -a --delete "$SURFACE_REPO/system/" "$REPO_ROOT/assets/system/"'));

  section("2. The records are the host's own files");
  const records = await json("assets/instrument/RECORDS.json");
  ok("the record list is in the expected form", records.schema === "verifrax.host-records.v1" && Array.isArray(records.files));
  drift = [];
  for (const entry of records.files) {
    const copy = await bytes(`assets/instrument/${entry.path}`).catch(() => null);
    const source = await bytes(entry.source).catch(() => null);
    if (!copy || !source || !copy.equals(source) || sha256(copy) !== entry.sha256) drift.push(entry.path);
  }
  ok("every record the page reads is a byte copy of a file of this repository", drift.length === 0, drift.join(", "));
  const instrumentFiles = (await walk("assets/instrument")).map((p) => p.slice("assets/instrument/".length)).sort();
  const expected = ["RECORDS.json", "host.js", ...records.files.map((f) => f.path)].sort();
  ok("the instrument folder holds the module, the record list and the records, nothing else", same(instrumentFiles, expected), instrumentFiles.filter((f) => !expected.includes(f)).join(", "));

  section("3. The page");
  const cfg = await json("surface.host.json");
  const spec = cfg.instrument || {};
  const connect = /connect-src ([^;]+);/.exec(spec.contentSecurityPolicy || "");
  ok("the host configuration names the instrument in the kit's form",
    spec.markup === ".surface/host/instrument.html" && same(spec.stylesheets, [`${KIT}/system.css`]) && same(spec.modules, ["assets/instrument/host.js"]) && same(spec.preload, PRELOAD));
  ok("the page's policy is the kit's, with only the connections this host states", Boolean(connect) && spec.contentSecurityPolicy === policyFor(connect[1]) && /^'self'( https:\/\/\*\.verifrax\.net)?$/.test(connect[1]), spec.contentSecurityPolicy);
  const html = await text("index.html");
  const scripts = [...html.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1].trim());
  ok("the page runs one module and nothing else", same(scripts, ['type="module" src="assets/instrument/host.js"']), JSON.stringify(scripts));
  ok("the page links the kit's stylesheet", html.includes(`<link rel="stylesheet" href="${KIT}/system.css">`));
  ok("the page states its policy before anything loads", html.indexOf('http-equiv="Content-Security-Policy"') > 0 && html.indexOf('http-equiv="Content-Security-Policy"') < html.indexOf("<title>") && html.includes(spec.contentSecurityPolicy.replace(/'/g, "&#x27;")));
  const block = (/<section class="instrument"[\s\S]*?\n    <\/section>\n/.exec(html) || [""])[0];
  ok("the page carries no style block and no inline handler, and the instrument carries no inline style", block.length > 0 && !/<style\b/.test(html) && !/\son[a-z]+\s*=/.test(html) && !/\sstyle=/.test(block));
  const missingIds = IDS.filter((id) => html.split(`id="${id}"`).length !== 2);
  ok("the page carries the shared skeleton, each part once", missingIds.length === 0, missingIds.join(", "));
  ok("the world's canvas is the page's space: no box around it", /<noscript>[^\n]*<\/noscript>\n\n      <canvas class="world" id="stage"/.test(html) && !/class="[^"]*(stage-box|frame)[^"]*"/.test(html));
  const skeleton = await text(`${KIT}/instrument.html`);
  const markup = await text(".surface/host/instrument.html");
  const shape = (s) => s.replace(/\{\{[a-z_]+\}\}/g, "").replace(/>[^<>]*</g, "><");
  ok("the host's markup is the shared skeleton with its own words", shape(markup) === shape(skeleton));
  ok("the host says what its instrument is for, in words that need no script", ["instrument-title", "instrument-lead", "result-empty"].every((id) => new RegExp(`id="${id}">[^<]{3,}<`).test(markup)) && /<noscript><p class="fine">[^<]{10,}<\/p><\/noscript>/.test(markup));
  const missing = await text("404.html");
  ok("the page for an unpublished address runs nothing and draws nothing", !/<script\b|<canvas\b/.test(missing));
  const entry = cfg.entry || null;
  const plain = (fragment) => fragment.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').trim();
  const first = (pattern, source = html) => plain((pattern.exec(source) || ["", ""])[1]);
  ok("the host states an entry: what a reader gets, the promise, and whom it is for", Boolean(entry) && ["headline", "promise", "audience"].every((k) => typeof entry[k] === "string" && entry[k].length > 8));
  if (entry) {
    ok("the page opens with the entry, word for word", first(/<h1>([\s\S]*?)<\/h1>/) === entry.headline && first(/<p class="lead">([\s\S]*?)<\/p>/) === entry.promise && first(/<p class="copy">([\s\S]*?)<\/p>/) === entry.audience);
    const standing = (/<section class="card" id="standing"[\s\S]*?<\/section>/.exec(html) || [""])[0];
    ok("what the host is and is not stays on the page, below the instrument, word for word",
      html.indexOf('id="standing"') > html.indexOf('id="instrument"') && first(/<h2>([\s\S]*?)<\/h2>/, standing) === cfg.title && first(/<p>([\s\S]*?)<\/p>/, standing) === cfg.description);
    ok("the entry names no amount of money", !MONEY.test(`${entry.headline} ${entry.promise} ${entry.audience}`));
    ok("the unpublished-address page keeps the host's plain title", first(/<h1>([\s\S]*?)<\/h1>/, missing) === `404 — ${cfg.title}`);
  }
  const module = await text("assets/instrument/host.js");
  const imports = [...module.matchAll(/(?:^|\n)\s*import\s[^;]*?from\s+"([^"]+)"/g), ...module.matchAll(/\bimport\(\s*"([^"]+)"\s*\)/g)].map((m) => m[1]);
  ok("the host module imports the kit and only files beside it", imports.includes("../system/system.js") && imports.every((i) => i === "../system/system.js" || /^\.\/[a-z0-9._/-]+$/.test(i)), imports.join(", "));
  ok("the host module starts the page under the host's own name", new RegExp(`name:\\s*"${String(cfg.host).replace(/^https:\/\//, "").replace(/\./g, "\\.")}"`).test(module));
  return { cfg, connect: connect ? connect[1] : "'self'" };
}

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".md": "text/markdown; charset=utf-8", ".svg": "image/svg+xml" };
function serve() {
  const server = createServer(async (req, res) => {
    try {
      const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "");
      let file = join(root, path);
      if (relative(root, file).startsWith("..")) throw new Error("outside");
      if ((await stat(file)).isDirectory()) file = join(file, "index.html");
      const body = await readFile(file);
      res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream", "cache-control": "no-store" });
      res.end(body);
    } catch {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found");
    }
  });
  return new Promise((done) => server.listen(0, "127.0.0.1", () => done({ server, base: `http://127.0.0.1:${server.address().port}` })));
}

async function loadBrowser() {
  const tries = [() => import("playwright"), () => Promise.resolve(createRequire(join(root, "package.json"))("playwright"))];
  for (const base of (process.env.NODE_PATH || "").split(":").filter(Boolean)) tries.push(() => Promise.resolve(createRequire(`${base}/`)("playwright")));
  for (const attempt of tries) {
    try {
      const mod = await attempt();
      const chromium = mod.chromium || (mod.default && mod.default.chromium);
      if (chromium) return chromium;
    } catch { /* try the next place */ }
  }
  return null;
}

async function checkBrowser(chromium, { cfg }) {
  section("4. The page itself, in a real browser");
  const hostName = String(cfg.host).replace(/^https:\/\//, "");
  const hostCheck = (await exists("scripts/check-host.mjs")) ? await import(pathToFileURL(join(root, "scripts/check-host.mjs")).href) : {};
  const manifest = await json(`${KIT}/data/verifrax-observatory.json`);
  const webHosts = manifest.hosts.filter((x) => /^https:\/\/[a-z0-9.-]+\.verifrax\.net\/?$/i.test(String(x.url || "")));
  const me = manifest.hosts.find((x) => x.host === hostName);
  const owner = me ? me.owner_repo.split("/").pop().toLowerCase() : "";
  const mine = manifest.enterprise_products.filter((p) => String(p.maps_to).split("+").map((s) => s.trim().toLowerCase()).includes(owner));
  const offer = await json(`${KIT}/offer.json`);
  const { server, base } = await serve();
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const ready = (page) => page.waitForFunction(() => document.documentElement.dataset.ready === "true", null, { timeout: 90000 });

  /* Opens the page with every request to another address either answered by the host's own check or refused and counted. */
  async function open(target, viewport, { tamper = false } = {}) {
    const context = await target.newContext({ viewport, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const problems = [];
    const outside = [];
    page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR_/.test(m.text())) problems.push(m.text()); });
    page.on("pageerror", (e) => problems.push(String(e.message || e)));
    await context.route("**/*", async (route) => {
      const url = route.request().url();
      if (url.startsWith(base)) {
        if (tamper && url.endsWith("/data/projection-attestation.json")) {
          const body = await bytes(`${KIT}/data/projection-attestation.json`);
          return route.fulfill({ status: 200, contentType: "application/json", body: Buffer.from(body.toString("utf8").replace(/[0-9a-f]/, (c) => (c === "0" ? "1" : "0"))) });
        }
        return route.continue();
      }
      if (hostCheck.answer) {
        const answer = await hostCheck.answer(url, { root, bytes });
        if (answer) return route.fulfill({ headers: { "access-control-allow-origin": "*" }, ...answer });
      }
      outside.push(url);
      return route.abort();
    });
    await page.goto(`${base}/`, { waitUntil: "domcontentloaded" });
    await ready(page);
    return { context, page, problems, outside };
  }

  try {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      const wide = viewport.width >= 900;
      const at = wide ? "wide" : "narrow";
      const { context, page, problems, outside } = await open(browser, viewport);
      const seen = await page.evaluate(() => {
        const v = window.verifrax;
        const rect = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; };
        const stage = document.getElementById("stage");
        const cs = getComputedStyle(stage);
        const boxed = [];
        for (let el = stage.parentElement; el && el !== document.documentElement; el = el.parentElement) {
          const s = getComputedStyle(el);
          if (s.overflow !== "visible" || s.borderTopWidth !== "0px" || s.borderRadius !== "0px" || s.clipPath !== "none") boxed.push(el.tagName + "." + el.className);
        }
        const census = v.census();
        const expected = v.expected() || {};
        return {
          host: v.host(), mode: v.mode(), renderer: v.renderer(), here: v.here(), controls: document.documentElement.dataset.controls,
          censusSame: Object.keys(expected).length > 0 && Object.keys(expected).every((k) => census[k] === expected[k]),
          stage: rect(stage), position: cs.position, border: cs.borderTopWidth, radius: cs.borderTopLeftRadius, outline: cs.outlineStyle, boxed,
          view: { w: innerWidth, h: innerHeight }, sideways: document.documentElement.scrollWidth - innerWidth,
          column: rect(document.getElementById("instrument-in")), gap: rect(document.getElementById("window")),
          labels: [...document.querySelectorAll("#labels .l3d.on")].map((el) => Math.round(el.getBoundingClientRect().left)),
          covered: document.getElementById("labels").dataset.covered,
          system: [...document.querySelectorAll("#system a")].map((a) => [a.textContent, a.getAttribute("href"), a.getAttribute("aria-current")]),
          systemHidden: document.getElementById("system").hidden,
          paidHidden: document.getElementById("paid").hidden,
          paid: [...document.querySelectorAll("#paid a[data-product]")].map((a) => [a.dataset.product, a.getAttribute("href")]),
          steps: [...document.querySelectorAll("#paid #steps li")].map((li) => [li.dataset.step, li.querySelector("b").textContent, li.querySelector("span").textContent]),
          principle: (document.getElementById("offer-principle") || {}).textContent || "",
          pilot: (document.getElementById("ask-pilot") || { getAttribute: () => null }).getAttribute("href"),
          paidText: document.getElementById("paid").innerText,
          plain: [...document.querySelectorAll("#paid .plain")].map((el) => el.textContent),
          title: document.getElementById("instrument-title").textContent, error: document.getElementById("instrument-error").hidden
        };
      });
      ok(`${at}: the page starts under its own name and its instrument is ready`, seen.host === hostName && seen.controls === "ready" && seen.error, JSON.stringify({ host: seen.host, controls: seen.controls }));
      ok(`${at}: the signed snapshot verifies and the world is drawn from it`, /^(FULL_OBSERVATORY|SAFE_PROJECTION)$/.test(seen.mode) && seen.renderer === "webgl" && seen.censusSame, JSON.stringify({ mode: seen.mode, renderer: seen.renderer, census: seen.censusSame }));
      ok(`${at}: the world fills the window and has no frame`, seen.position === "fixed" && seen.stage.x === 0 && seen.stage.y === 0 && seen.stage.w === seen.view.w && seen.stage.h === seen.view.h && seen.border === "0px" && seen.radius === "0px" && seen.boxed.length === 0, JSON.stringify({ stage: seen.stage, boxed: seen.boxed }));
      ok(`${at}: the page does not scroll sideways`, seen.sideways <= 0, String(seen.sideways));
      if (wide) ok("wide: the page is a column and the world has the rest", seen.column.x + seen.column.w < seen.view.w * 0.62 && seen.labels.length > 0 && seen.labels.every((x) => x >= seen.column.x + seen.column.w), JSON.stringify({ column: seen.column, labels: seen.labels.slice(0, 4) }));
      else ok("narrow: a gap in the column lets the world through", seen.gap.h >= 150 && seen.gap.w > 0, JSON.stringify(seen.gap));
      ok(`${at}: the host knows where it stands in the world`, Boolean(seen.here) && (seen.here.name === hostName || seen.here.name.toLowerCase() === owner), JSON.stringify(seen.here));
      ok(`${at}: every host of the signed snapshot is one step away, and this one is marked`,
        !seen.systemHidden && same(seen.system.map((s) => [s[0], s[1]]), webHosts.map((x) => [x.label, x.url])) && seen.system.filter((s) => s[2] === "page").length === 1 && (seen.system.find((s) => s[2] === "page") || [])[1] === (me || {}).url,
        JSON.stringify(seen.system.map((s) => s[0])));
      const wanted = (mine.length ? mine : manifest.enterprise_products).map((p) => p.id);
      ok(`${at}: the paid layer is the one the signed snapshot names, and it opens at the intake`,
        !seen.paidHidden && same(seen.paid.map((p) => p[0]), wanted) && seen.paid.every((p) => p[1] === `https://apply.verifrax.net/#demo=${p[0]}`), JSON.stringify(seen.paid));
      const layer = mine.length === 1 ? `&layer=${mine[0].id}` : "";
      ok(`${at}: the paid card says how to start, as the one offer states it, and what paying does not buy`,
        same(seen.steps, offer.steps.map((x) => [x.id, x.name, x.text])) && seen.principle === offer.principle);
      ok(`${at}: each paid layer shown has its plain sentence, and no amount of money appears`,
        same(seen.plain, (mine.length ? mine : manifest.enterprise_products.filter((p) => p.paid_layer)).map((p) => offer.layers.find((l) => l.id === p.id).plain)) && !MONEY.test(seen.paidText), (MONEY.exec(seen.paidText) || [""])[0]);
      ok(`${at}: the pilot is asked for at the intake, and the link says which host and layer it is about`,
        seen.pilot === `https://apply.verifrax.net/#demo=${offer.pilot.id}${layer}&from=${hostName}`, String(seen.pilot));
      if (!hostCheck.answer) ok(`${at}: the page asks no other address for anything`, outside.length === 0, outside.slice(0, 3).join(", "));
      else ok(`${at}: the page asks only the addresses its own check answers`, outside.length === 0, outside.slice(0, 3).join(", "));
      if (hostCheck.check) await hostCheck.check({ page, ok, at, wide, base, root, hostName });
      const after = await page.evaluate(() => {
        const next = document.getElementById("next-step");
        let kept = document.cookie.length;
        try { kept += localStorage.length + sessionStorage.length; } catch { /* storage is off: nothing can have been kept */ }
        return { result: Boolean(window.verifrax.result()), asked: window.verifrax.asked(), count: document.querySelectorAll(".next-step").length,
          text: next ? next.textContent : "", href: next ? next.querySelector("a").getAttribute("href") : null, inside: Boolean(next && next.closest("#result")), kept };
      });
      /* The intake does not offer its own visitor a pilot: that visitor is already asking. */
      const intakeHost = (manifest.hosts.find((x) => x.role === "intake") || {}).host;
      ok(`${at}: the paid first step is named under a result the visitor asked for, once, and not otherwise`,
        after.result && after.asked && hostName !== intakeHost
          ? after.count === 1 && after.inside && after.text.includes(offer.after_use.text) && after.href === `https://apply.verifrax.net/#demo=${offer.pilot.id}${layer}&from=${hostName}`
          : after.count === 0, JSON.stringify(after));
      ok(`${at}: nothing about the visit was stored on the device`, after.kept === 0, String(after.kept));
      ok(`${at}: the page raises no error`, problems.length === 0, problems.slice(0, 2).join(" | "));
      await page.click("#mode");
      ok(`${at}: the projection badge opens the projection check`, await page.evaluate(() => document.getElementById("audit").open && document.getElementById("key-fingerprint").textContent.length === 64 && document.querySelectorAll("#gate-checks li").length >= 10));
      await context.close();
    }

    /* The snapshot altered by one character: nothing it names is shown as fact, and the instrument still runs. */
    {
      const { context, page } = await open(browser, { width: 1280, height: 800 }, { tamper: true });
      const seen = await page.evaluate(() => ({ mode: window.verifrax.mode(), system: document.getElementById("system").hidden, paid: document.getElementById("paid").hidden, controls: document.documentElement.dataset.controls }));
      ok("with the snapshot altered, the page says blocked, names no host and no paid layer, and keeps its instrument", seen.mode === "BLOCKED_PROJECTION" && seen.system && seen.paid && /^(ready|failed)$/.test(seen.controls), JSON.stringify(seen));
      await context.close();
    }

    /* Without WebGL the same layout is drawn flat, and the instrument is as usable as before. */
    const plain = await chromium.launch({ args: ["--disable-3d-apis", "--disable-gpu"] });
    try {
      const { context, page } = await open(plain, { width: 1280, height: 800 });
      const flat = await page.evaluate(() => ({ renderer: window.verifrax.renderer(), hidden: document.getElementById("stage").hidden, plan: !document.getElementById("plan").hidden, position: getComputedStyle(document.getElementById("plan")).position, border: getComputedStyle(document.getElementById("plan")).borderTopWidth, controls: document.documentElement.dataset.controls }));
      ok("without WebGL the same layout is drawn flat, fixed and with no frame, and the instrument is ready", flat.renderer === "plan" && flat.hidden && flat.plan && flat.position === "fixed" && flat.border === "0px" && flat.controls === "ready", JSON.stringify(flat));
      await page.evaluate(() => { const el = document.querySelector('#plan [data-kind="chamber"]'); el.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
      const picked = await page.evaluate(() => ({ open: !document.getElementById("inspector").hidden, kind: document.getElementById("inspector-kind").textContent, name: document.getElementById("inspector-name").textContent }));
      ok("picking a chamber in the world says what it is", picked.open && /^Chamber/.test(picked.kind) && picked.name.length > 2, JSON.stringify(picked));
      await page.keyboard.press("Escape");
      ok("Escape puts the description away", await page.evaluate(() => document.getElementById("inspector").hidden));
      await context.close();
    } finally {
      await plain.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
}

let facts = null;
try {
  facts = await checkFiles();
} catch (error) {
  ok("the file checks finish", false, String(error && error.message ? error.message : error).split("\n")[0]);
}
if (facts && !flags.has("--no-browser")) {
  const chromium = await loadBrowser();
  if (chromium) {
    try {
      await checkBrowser(chromium, facts);
    } catch (error) {
      ok("the browser run finishes", false, String(error && error.message ? error.message : error).split("\n")[0]);
    }
  } else if (flags.has("--require-browser")) ok("Playwright is installed for the browser checks", false, "npm install --no-save playwright && npx playwright install chromium");
  else process.stdout.write("\nNOTE  No browser is installed, so the page itself was not opened.\n");
}

process.stdout.write("\n");
for (const failure of failures) process.stdout.write(`FAIL  ${failure}\n`);
process.stdout.write(failures.length ? `${failures.length} failed, ${passed} passed\n` : `all ${passed} checks passed\n`);
process.exit(failures.length ? 1 : 0);
