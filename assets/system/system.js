/*
 * VERIFRAX system: the one world behind every host page, and the parts every host instrument is built from.
 *
 * This file is form. It draws the same world on every host, from the same files and the same signed
 * snapshot, and it gives a host's instrument its controls, its result and its place on the page.
 * A host's function is not here. It lives in that host's own repository, in assets/instrument/host.js,
 * which imports this file and says what the host does with its own records.
 *
 * What it does, in order:
 *   1. hands the page to the host's instrument, so the host's function never waits for a picture
 *   2. runs the projection gate on the signed snapshot under data/
 *   3. draws the world from that snapshot, lit only as far as the gate allows, and marks where this host stands in it
 *   4. names the other hosts and the paid layer, both read from the signed snapshot and never typed here
 *   5. says how to start, in the words of the one offer every surface repeats, and names the paid first step
 *      once after the instrument has done something a visitor asked for
 *
 * Nothing is fetched from another host by this file, and nothing about a visit is stored or sent anywhere.
 */
import * as Proof from "./assets/proof.js";
import { evaluateGate, FULL, SAFE, BLOCKED } from "./assets/gate.js";
import { layout, expectedCensus, RADII } from "./assets/layout.js";

export { Proof };
export const VERSION = "1.1.0";

const HERE = new URL("./", import.meta.url);
const DATA_BASE = new URL("data/", HERE).href;
const ASSET_BASE = HERE.href;
/* The shared files, named so that anyone can compare them between hosts. */
const WORLD = Object.freeze({
  proof: new URL("assets/proof.js", HERE).href,
  gate: new URL("assets/gate.js", HERE).href,
  layout: new URL("assets/layout.js", HERE).href,
  scene: new URL("assets/scene.js", HERE).href,
  engine: new URL("vendor/three.module.min.js", HERE).href,
  data: DATA_BASE
});

const reducedMotion = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const wide = () => typeof matchMedia === "function" && matchMedia("(min-width: 900px)").matches;
const $ = (id) => document.getElementById(id);

function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === false || value === null || value === undefined) continue;
    if (key === "class") el.className = value;
    else if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (value === true) el.setAttribute(key, "");
    else el.setAttribute(key, String(value));
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

const state = { host: null, gate: null, manifest: null, renderer: "none", rendererNote: "", here: null, report: null, offer: null, intake: null, mine: [], asked: false };
const nullView = {
  plan: null, focus() {}, setInsets() {}, setMode() {}, setScan() {}, resetJourney() {}, select() {}, playJourney() {}, find: () => null,
  census: () => ({}), appearance: () => ({ mode: state.gate ? state.gate.mode : "pending", pads: [] })
};
let view = nullView;

/* ---------- words and numbers ---------- */

const short = (hex) => (hex && hex.length > 20 ? `${hex.slice(0, 10)}…${hex.slice(-6)}` : hex || "");
const fmtTime = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : `${d.toISOString().replace("T", " ").replace(/\.\d+Z$/, "")} UTC`;
};
function fmtBytes(n) {
  if (!Number.isFinite(n)) return "";
  if (n < 1024) return `${n} byte${n === 1 ? "" : "s"}`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = n / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) { value /= 1024; i += 1; }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[i]}`;
}
function explain(error) {
  const code = error && error.message ? error.message : String(error);
  const known = {
    E_NO_WEBCRYPTO: "This browser provides no cryptography here. Open the page over https in a current browser.",
    E_SHARE_TOO_LARGE: "That link does not carry a readable proof.",
    E_PROOF_TOO_LARGE: "That is too large to be a proof.",
    E_NOT_AN_OBJECT: "That is not a proof object."
  };
  if (known[code]) return known[code];
  if (error instanceof SyntaxError) return "That is not valid JSON.";
  return `Not completed: ${code}`;
}

/* ---------- parts a host instrument is built from ---------- */

async function copyText(text, button) {
  let ok = false;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch {
    const area = h("textarea", { class: "visually-hidden", readonly: true });
    area.value = text;
    document.body.append(area);
    area.select();
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    area.remove();
  }
  if (button) {
    const label = button.dataset.label || button.textContent;
    button.dataset.label = label;
    button.textContent = ok ? "Copied" : "Copy failed";
    setTimeout(() => { button.textContent = label; }, 1600);
  }
  return ok;
}
function download(name, text, type = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h("a", { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const button = (label, onclick, { primary = false, small = false, id } = {}) =>
  h("button", { class: `btn ${primary ? "primary" : "ghost"}${small ? " small" : ""}`, type: "button", id, onclick }, label);
const link = (label, href, { primary = false, small = false, id } = {}) =>
  h("a", { class: `btn ${primary ? "primary" : "ghost"}${small ? " small" : ""}`, href, id, rel: "noopener" }, label);
const copyButton = (label, getText, id) => button(label, (event) => copyText(getText(), event.currentTarget), { small: true, id });
const row = (...children) => h("div", { class: "pick" }, ...children);
const note = (...children) => h("p", { class: "fine" }, ...children);

/* A button that opens the file picker. The file never leaves the device unless the host's own code sends it, and none does. */
function fileButton(label, onFile, { accept, primary = false, id } = {}) {
  const input = h("input", { class: "visually-hidden", type: "file", id, accept });
  input.addEventListener("change", () => {
    const file = input.files && input.files[0];
    input.value = "";
    if (file) onFile(file);
  });
  return [input, h("label", { class: `btn ${primary ? "primary" : "ghost"}`, for: id }, label)];
}

/* A labelled text field. One line by default, several with rows. */
function field({ id, label, placeholder = "", rows = 0, value = "", type = "text" }) {
  const input = rows
    ? h("textarea", { id, rows, placeholder, spellcheck: "false", autocomplete: "off", autocapitalize: "off" })
    : h("input", { id, type, placeholder, spellcheck: "false", autocomplete: "off", autocapitalize: "off" });
  input.value = value;
  return { el: h("div", { class: "field" }, h("label", { for: id }, label), input), input };
}

/* Label and value pairs. A value may be text or an element. Empty values are left out. */
function facts(pairs) {
  const dl = h("dl", { class: "facts" });
  for (const [label, value] of pairs) {
    if (value === null || value === undefined || value === "") continue;
    dl.append(h("dt", {}, label), h("dd", {}, value));
  }
  return dl;
}
const code = (value) => h("pre", { class: "code" }, typeof value === "string" ? value : JSON.stringify(value, null, 2));

/* Rows of a measurement or a listing. Each is { state, name, value, text, href }; state is proven, self, failed or none. */
function rows(items) {
  return h("ul", { class: "rows" }, ...items.map((item) => h("li", { "data-state": item.state || "none", "data-name": item.name },
    h("span", { class: "dot", "aria-hidden": "true" }),
    h("b", {}, item.href ? h("a", { href: item.href, rel: "noopener" }, item.name) : item.name),
    h("span", { class: "value" }, item.value || ""),
    item.text ? h("span", { class: "text" }, item.text) : null)));
}

/* The one-word outcome of an instrument. tone is proven, self, failed or none: the four states the journey uses everywhere. */
function verdict({ kicker = "", word, tone = "none", line = "" }) {
  return h("div", { class: "verdict", "data-tone": tone, "data-word": word },
    kicker ? h("div", { class: "verdict-kicker" }, kicker) : null,
    h("p", { class: "verdict-word" }, word),
    line ? h("p", { class: "verdict-line" }, line) : null);
}

function showError(text) {
  const el = $("instrument-error");
  el.textContent = text || "";
  el.hidden = !text;
}
/* Progress is a line along the foot of the input card. It takes no room and moves nothing. */
function progress(fraction) {
  const bar = $("progress-bar");
  bar.hidden = fraction === null || fraction === undefined;
  if (!bar.hidden) bar.style.width = `${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%`;
  view.setScan(bar.hidden ? null : fraction);
}

/* Brings a new result into view: beside the world on a wide screen, under the gap that shows the world on a narrow one. */
function reveal() {
  const box = $("result").firstElementChild;
  if (!box) return;
  const target = wide() ? box : $("window");
  const top = target.getBoundingClientRect().top;
  const pinned = Number.parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
  const inPlace = wide() ? top >= pinned && top <= innerHeight * 0.55 : Math.abs(top - pinned) <= 24;
  if (!inPlace) target.scrollIntoView({ block: "start", behavior: reducedMotion ? "auto" : "smooth" });
}
/*
 * The paid first step, named once under a result the visitor asked for.
 * It is decided from what is on the page now: the host, its layer in the signed snapshot, and the offer.
 * Nothing about the visit is stored on the device or sent anywhere. The link carries the host and the layer
 * after the #, which no server receives, so the intake can say what the request is about.
 */
function askAddress(id, { layer = null, from = false } = {}) {
  if (!state.intake) return null;
  const parts = [`demo=${encodeURIComponent(id)}`];
  if (layer) parts.push(`layer=${encodeURIComponent(layer)}`);
  if (from && state.host) parts.push(`from=${encodeURIComponent(state.host.name)}`);
  return `${state.intake.replace(/\/?$/, "/")}#${parts.join("&")}`;
}
const isIntake = () => { try { return Boolean(state.host && state.intake && new URL(state.intake).host === state.host.name); } catch { return false; } };
function offerNext() {
  const old = $("next-step");
  if (old) old.remove();
  const offer = state.offer;
  if (!state.asked || !offer || !offer.after_use || !offer.pilot || !state.intake || $("result").hidden) return;
  /* On the intake itself the visitor is already asking. */
  if (isIntake()) return;
  const layer = state.mine.length === 1 ? state.mine[0].id : null;
  $("result").append(h("p", { class: "next-step", id: "next-step" }, offer.after_use.text, " ",
    h("a", { href: askAddress(offer.pilot.id, { layer, from: true }), "data-ask": offer.pilot.id }, offer.after_use.action)));
}

/* The result card. report is the same outcome as plain data, for checks, agents and the curious. */
function setResult(nodes, report = null, { quiet = false } = {}) {
  state.report = report;
  state.asked = !quiet;
  $("result").replaceChildren(...[nodes].flat().filter(Boolean));
  $("result").hidden = false;
  $("result-empty").hidden = true;
  offerNext();
  syncInsets(true);
  if (!quiet) reveal();
}
function clearResult() {
  state.report = null;
  state.asked = false;
  $("result").replaceChildren();
  $("result").hidden = true;
  $("result-empty").hidden = false;
  syncInsets(true);
}

/*
 * A register: the host's own records, listed, searchable and openable.
 * records are plain objects. title and summary say how one is named; text says what search looks at.
 */
function register({ id, label, records, title, summary = () => "", text, onOpen, placeholder = "Search", limit = 8 }) {
  const input = h("input", { id, type: "search", placeholder, spellcheck: "false", autocomplete: "off", autocapitalize: "off" });
  const count = h("p", { class: "register-count", "aria-live": "polite" });
  const list = h("ul", { class: "register-list" });
  const haystack = records.map((r) => String(text ? text(r) : `${title(r)} ${summary(r)} ${JSON.stringify(r)}`).toLowerCase());
  let showAll = false;
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    const hits = records.filter((r, i) => !q || haystack[i].includes(q));
    const shown = showAll || q ? hits : hits.slice(0, limit);
    count.textContent = q
      ? `${hits.length} of ${records.length} match`
      : `${records.length} record${records.length === 1 ? "" : "s"}`;
    list.replaceChildren(...shown.map((r) => h("li", {},
      h("button", { type: "button", class: "register-item", onclick: () => onOpen(r) },
        h("b", {}, title(r)), summary(r) ? h("span", {}, summary(r)) : null))));
    if (!q && !showAll && hits.length > shown.length) {
      list.append(h("li", {}, h("button", { type: "button", class: "register-more", onclick: () => { showAll = true; draw(); } }, `Show all ${hits.length}`)));
    }
  };
  input.addEventListener("input", draw);
  draw();
  return {
    el: h("div", { class: "register" }, h("label", { class: "visually-hidden", for: id }, label), input, count, list),
    input,
    find: (predicate) => records.find(predicate) || null,
    search(query) { input.value = query; draw(); }
  };
}

/*
 * A catalogue: a register whose records open in the result card and can be linked to by id.
 * An entry is { id, title, summary, kind, search, view }. view() returns what the record says:
 *   { verdict, facts, body, related: [{ label, href }], raw, source, report }
 * The address carries the open record after the #, so a record on one host can point at a record on another.
 */
function catalog({ controls, entries, label, placeholder }) {
  const byId = new Map(entries.map((entry) => [String(entry.id).toLowerCase(), entry]));
  function open(entry, asked) {
    showError("");
    const seen = entry.view();
    const related = (seen.related || []).filter((r) => r && r.href);
    setResult([
      verdict(seen.verdict),
      seen.facts ? facts(seen.facts) : null,
      ...(seen.body || []),
      related.length ? h("div", { class: "actions", "data-part": "related" }, ...related.map((r) => link(r.label, r.href, { small: true }))) : null,
      h("div", { class: "actions" },
        copyButton("Copy link to this record", () => `${location.origin}${location.pathname}#id=${encodeURIComponent(entry.id)}`, "copy-record-link"),
        seen.source ? link("Source", seen.source, { small: true, id: "record-source" }) : null),
      seen.raw !== undefined ? h("details", { id: "record-raw" }, h("summary", {}, "The record as published"), code(seen.raw)) : null
    ], { id: entry.id, kind: entry.kind, ...(seen.report || {}) }, { quiet: !asked });
    try { history.replaceState(null, "", `#id=${encodeURIComponent(entry.id)}`); } catch { /* the address is a convenience */ }
  }
  const reg = register({
    id: "lookup", label, records: entries, placeholder,
    title: (entry) => entry.title, summary: (entry) => entry.summary,
    text: (entry) => `${entry.id} ${entry.title} ${entry.summary} ${entry.kind || ""} ${entry.search || ""}`,
    onOpen: (entry) => open(entry, true)
  });
  /* Enter on an exact id opens that record. */
  reg.input.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    const entry = byId.get(reg.input.value.trim().toLowerCase());
    if (entry) open(entry, true);
  });
  controls.append(reg.el);
  const fromAddress = () => {
    const linked = /[#&]id=([^&]+)/.exec(location.hash);
    if (!linked) return;
    let wanted = linked[1];
    try { wanted = decodeURIComponent(wanted); } catch { /* shown as it came */ }
    const entry = byId.get(wanted.toLowerCase());
    /* A visitor who arrives by a link to a record came for that record, so it is brought into view. */
    if (entry) open(entry, true);
    else { clearResult(); showError(`No record named ${wanted.slice(0, 80)} is published here.`); }
  };
  window.addEventListener("hashchange", fromAddress);
  fromAddress();
  return { open, find: (id) => byId.get(String(id).toLowerCase()) || null, search: reg.search };
}

/* Reads a file this host publishes itself. Another origin is refused here, so a host reads only its own records. */
async function readOwn(path, { limit = 4_000_000 } = {}) {
  const url = new URL(path, document.baseURI);
  if (url.origin !== location.origin) throw new Error(`${path} is not on this host`);
  const response = await fetch(url, { cache: "no-cache" });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > limit) throw new Error(`${path} is larger than this page reads`);
  return { bytes, text: new TextDecoder().decode(bytes), sha256: await Proof.sha256Hex(bytes) };
}
async function readJson(path, options) {
  const file = await readOwn(path, options);
  return { ...file, json: JSON.parse(file.text) };
}

/* Files dropped anywhere on the page go to the host's handler. */
function onDrop(handler) {
  let depth = 0;
  const has = (event) => event.dataTransfer && [...event.dataTransfer.types].includes("Files");
  document.addEventListener("dragenter", (event) => { if (has(event)) { depth += 1; document.body.classList.add("dragging"); } });
  document.addEventListener("dragleave", (event) => { if (has(event)) { depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove("dragging"); } });
  document.addEventListener("dragover", (event) => { if (has(event)) event.preventDefault(); });
  document.addEventListener("drop", (event) => {
    if (!has(event)) return;
    event.preventDefault();
    depth = 0;
    document.body.classList.remove("dragging");
    const files = [...event.dataTransfer.files];
    if (files.length) handler(files);
  });
}

export const ui = Object.freeze({
  h, $, short, fmtTime, fmtBytes, explain, copyText, copyButton, download, button, link, row, note, fileButton, field,
  facts, code, rows, verdict, showError, progress, setResult, clearResult, register, catalog, readOwn, readJson, onDrop
});

/* ---------- what a picked object is ---------- */

const KIND = { chamber: "Chamber", repository: "Repository", front_gate: "Front gate", host: "Host", stage: "Journey stage", core: "Core" };
function showInspector(item) {
  const box = $("inspector");
  if (!item) {
    box.hidden = true;
    return;
  }
  const here = state.here && item === state.here;
  $("inspector-kind").textContent = here ? `${KIND[item.kind] || item.kind} · you are here` : KIND[item.kind] || item.kind;
  $("inspector-name").textContent = item.name;
  let text = "";
  if (item.kind === "chamber") text = `${item.question} It owns ${item.role}.`;
  else if (item.kind === "repository") text = `${String(item.role || "").replace(/-/g, " ")}. Licence ${item.license || "not stated"}.`;
  else if (item.kind === "front_gate") text = "Everything enters here and is checked before it may count.";
  else if (item.kind === "host") text = `${item.role}. It must not be: ${(item.mustNotBe || []).join(", ") || "anything else"}.`;
  else if (item.kind === "stage") text = `${item.role}.${item.mapsTo ? ` Handled by ${item.mapsTo}.` : ""}`;
  else if (item.kind === "core") text = "The accepted-truth core. This page is a projection derived from it, never the source of it.";
  $("inspector-text").textContent = text.charAt(0).toUpperCase() + text.slice(1);
  const actions = [];
  if (item.url && !here) actions.push(h("a", { href: item.url, rel: "noopener" }, item.kind === "host" ? "Go there" : "Open"));
  $("inspector-actions").replaceChildren(...actions);
  box.hidden = false;
}

/* ---------- the gate on this page's own picture ---------- */

const MODE_LABEL = { [FULL]: "FULL PROJECTION", [SAFE]: "SAFE PROJECTION", [BLOCKED]: "BLOCKED" };
const MODE_SUMMARY = {
  [FULL]: "Every check passed. The projection is drawn at full authority.",
  [SAFE]: "The signed data is intact, but not everything it attests could be confirmed here. Authority is visibly reduced: no beams, dim caps, an open core.",
  [BLOCKED]: "The signed data is missing, altered, or not signed by the pinned key. Only bare structure is drawn."
};
function renderGate() {
  const gate = state.gate;
  document.documentElement.dataset.mode = gate.mode;
  $("mode").dataset.mode = gate.mode;
  $("mode-text").textContent = MODE_LABEL[gate.mode] || "BLOCKED";
  $("mode").setAttribute("aria-label", `Projection status: ${(MODE_LABEL[gate.mode] || "BLOCKED").toLowerCase()}. Open the projection check.`);
  $("gate-summary").textContent = MODE_SUMMARY[gate.mode] || MODE_SUMMARY[BLOCKED];
  $("gate-checks").replaceChildren(...gate.checks.map((c) =>
    h("li", { "data-status": c.status, "data-check": c.id }, c.text, c.detail ? h("small", {}, c.detail) : null)));
  $("key-fingerprint").textContent = gate.keyFingerprint || "unreadable";
  const manifest = gate.documents && gate.documents.manifest;
  $("snapshot-line").textContent = manifest
    ? `Projection: ${manifest.projection_id || gate.projectionId || "unnamed"}, generated ${manifest.generated_at || "at an unstated time"}. It can be older than the system it depicts.`
    : "Projection: unreadable.";
}

/* ---------- the system, read from the signed snapshot ---------- */

const repoName = (owner) => String(owner || "").split("/").pop().toLowerCase();
const isWeb = (entry) => /^https:\/\/[a-z0-9.-]+\.verifrax\.net\/?$/i.test(String(entry.url || ""));

/* The other hosts of the system, with this one marked. A strip of links: every host is one step from every other. */
function renderSystem(manifest) {
  const hosts = (Array.isArray(manifest.hosts) ? manifest.hosts : []).filter(isWeb);
  const nav = $("system");
  if (!hosts.length) return;
  nav.replaceChildren(...hosts.map((entry) => {
    const here = entry.host === state.host.name;
    return h("a", { href: entry.url, "aria-current": here ? "page" : null, title: entry.role, "data-host": entry.host }, entry.label);
  }));
  nav.hidden = false;
}

/*
 * The offer: one file of commercial wording that every surface repeats, a byte copy of the root's.
 * It is not signed data. It adds a plain sentence for each layer, how to start, and what paying does not buy.
 * What a layer is called, which question it answers and where the intake is still come from the signed snapshot.
 * It names no amount of money.
 */
async function readOffer() {
  try {
    const response = await fetch(new URL("offer.json", HERE), { cache: "no-cache" });
    const listed = response.ok ? await response.json() : null;
    if (listed && listed.schema === "verifrax.offer.v1" && Array.isArray(listed.steps) && listed.steps.length) return listed;
  } catch { /* without the offer the paid layer is still named, as the signed snapshot names it */ }
  return null;
}

/* The paid layer, as the signed snapshot names it. A host with a layer of its own shows that one; the others show all of them. */
function renderPaid(manifest) {
  const products = Array.isArray(manifest.enterprise_products) ? manifest.enterprise_products.filter((p) => p.paid_layer) : [];
  const hosts = Array.isArray(manifest.hosts) ? manifest.hosts : [];
  const me = hosts.find((entry) => entry.host === state.host.name);
  const intake = hosts.find((entry) => entry.role === "intake" && isWeb(entry));
  const box = $("paid");
  if (!products.length || !intake) return;
  const mine = me ? products.filter((p) => String(p.maps_to || "").split("+").map((part) => part.trim().toLowerCase()).includes(repoName(me.owner_repo))) : [];
  state.intake = intake.url;
  state.mine = mine;
  const offer = state.offer;
  const plain = new Map(((offer && offer.layers) || []).map((layer) => [layer.id, layer.plain]));
  const ask = (p) => askAddress(p.id);
  const start = offer ? [
    h("h3", { class: "start-title" }, "How to start"),
    h("ol", { class: "steps", id: "steps" }, ...offer.steps.map((step) => h("li", { "data-step": step.id }, h("b", {}, step.name), h("span", {}, step.text)))),
    offer.principle ? h("p", { class: "principle", id: "offer-principle" }, offer.principle) : null
  ] : [];
  const pilot = offer && offer.pilot
    ? h("a", { class: "btn primary", id: "ask-pilot", href: askAddress(offer.pilot.id, { layer: mine.length === 1 ? mine[0].id : null, from: true }), "data-ask": offer.pilot.id }, (offer.after_use && offer.after_use.action) || "Ask for a pilot")
    : null;
  if (mine.length) {
    box.replaceChildren(
      h("p", { class: "tag" }, "Paid layer"),
      ...mine.flatMap((p) => [
        h("h2", {}, p.name),
        plain.get(p.id) ? h("p", { class: "plain" }, plain.get(p.id)) : null,
        h("p", { class: "question" }, p.buyer_outcome)
      ]),
      ...start,
      h("div", { class: "pick" }, pilot, ...mine.map((p) => h("a", { class: pilot ? "btn ghost" : "btn primary", href: ask(p), "data-product": p.id }, offer ? "Ask for this layer" : (p.cta || "Ask")))),
      h("p", { class: "fine", id: "offer-note" }, offer && offer.prices ? `${offer.prices} ` : "", "What this page does for free stays free. The paid layer is the same function, run for an organisation."));
  } else {
    box.replaceChildren(
      h("p", { class: "tag" }, "Paid layers of the system"),
      h("p", {}, "This surface is public and free. The system has ", String(products.length), " paid layers. Each opens at the intake."),
      h("ul", { class: "paid-list" }, ...products.map((p) => h("li", {},
        h("a", { href: ask(p), "data-product": p.id }, p.name), plain.get(p.id) ? h("span", { class: "plain" }, plain.get(p.id)) : null))),
      ...start,
      pilot ? h("div", { class: "pick" }, pilot) : null,
      offer && offer.prices ? h("p", { class: "fine", id: "offer-note" }, offer.prices) : null);
  }
  box.dataset.own = String(mine.length);
  box.hidden = false;
  offerNext();
}

/* ---------- plan view: the same layout, drawn flat, when WebGL is not available ---------- */

function createPlan({ container, manifest, mode, onPick }) {
  const plan = layout(manifest);
  const NS = "http://www.w3.org/2000/svg";
  const s = (tag, attrs, ...kids) => {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.append(...kids);
    return el;
  };
  const svg = s("svg", { viewBox: "-20.5 -20.5 41 41", role: "group", "aria-label": "Plan view of the VERIFRAX system" });
  for (const radius of Object.values(RADII)) svg.append(s("circle", { class: "p-ring", cx: 0, cy: 0, r: radius }));
  for (const rail of plan.rails) svg.append(s("line", { class: "p-rail", "data-kind": "rail", x1: rail.from.x, y1: rail.from.z, x2: rail.to.x, y2: rail.to.z }));
  const shapes = [];
  const pads = [];
  const add = (item, shape) => {
    shape.setAttribute("data-kind", item.kind);
    shape.setAttribute("tabindex", "0");
    shape.setAttribute("role", "button");
    shape.setAttribute("aria-label", item.name);
    const pick = () => { api.select(item); onPick(item); };
    shape.addEventListener("click", pick);
    shape.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); pick(); } });
    shapes.push({ item, shape });
    svg.append(shape);
  };
  for (const r of plan.repositories) {
    if (r.kind === "front_gate") {
      add(r, s("rect", { class: "p-unit", x: r.x - 2.2, y: r.z - 0.35, width: 4.4, height: 0.7 }));
      svg.append(s("text", { x: r.x, y: r.z + 1.5 }, `${r.name} · FRONT GATE`));
    } else add(r, s("rect", { class: "p-unit p-small", x: r.x - 0.24, y: r.z - 0.24, width: 0.48, height: 0.48 }));
  }
  for (const x of plan.hosts) add(x, s("circle", { class: "p-unit p-small", cx: x.x, cy: x.z, r: 0.42 }));
  for (const c of plan.chambers) {
    add(c, s("circle", { class: "p-unit", cx: c.x, cy: c.z, r: 1 }));
    svg.append(s("text", { x: c.x, y: c.z - 1.35 }, c.name));
  }
  add(plan.core, s("circle", { class: "p-unit", cx: 0, cy: 0, r: 1.5 }));
  for (const st of plan.stages) {
    const shape = s("circle", { class: "p-stage", cx: st.x, cy: st.z, r: 0.5, "data-state": "idle" });
    add(st, shape);
    pads.push({ item: st, shape });
  }
  container.replaceChildren(h("p", { class: "plan-caption" }, "PLAN VIEW · THIS BROWSER PROVIDED NO WEBGL FOR THE 3D SCENE"), svg);
  container.dataset.mode = mode;
  container.hidden = false;
  const api = {
    plan,
    focus() {}, setScan() {}, setInsets() {},
    setMode(next) { container.dataset.mode = next; },
    select(item) { for (const entry of shapes) entry.shape.classList.toggle("sel", Boolean(item) && entry.item === item); },
    find: (kind, id) => (shapes.find((entry) => entry.item.kind === kind && entry.item.id === id) || {}).item || null,
    resetJourney() { for (const pad of pads) pad.shape.setAttribute("data-state", "idle"); },
    playJourney(stages) {
      const byId = new Map((stages || []).map((x) => [x.id, x.state]));
      pads.forEach((pad) => pad.shape.setAttribute("data-state", byId.get(pad.item.id) || "none"));
    },
    census() {
      const counts = {};
      for (const el of svg.querySelectorAll("[data-kind]")) counts[el.getAttribute("data-kind")] = (counts[el.getAttribute("data-kind")] || 0) + 1;
      return counts;
    },
    appearance: () => ({ mode: container.dataset.mode, renderer: "plan", pads: pads.map((pad) => pad.shape.getAttribute("data-state")) })
  };
  return api;
}

/* ---------- where the world goes ---------- */

/*
 * Which part of the window the page leaves free. The scene centres the world there and keeps its labels there.
 * Wide: everything to the right of the column. Narrow: the gap between the action and the result, wherever
 * scrolling has put it, never less than a usable strip.
 */
function freeArea() {
  if (wide()) {
    const column = $("instrument-in").getBoundingClientRect();
    return { top: 0, bottom: 0, left: Math.round(Math.min(column.right + 20, innerWidth * 0.62)), right: 0 };
  }
  const gap = $("window").getBoundingClientRect();
  const least = Math.min(150, innerHeight);
  const top = Math.round(Math.max(0, Math.min(gap.top, innerHeight - least)));
  const bottom = Math.round(Math.max(0, Math.min(innerHeight - gap.bottom, innerHeight - top - least)));
  return { top, bottom, left: 0, right: 0 };
}
function syncInsets(immediate) {
  const free = freeArea();
  view.setInsets(free, { immediate: Boolean(immediate) });
  /* On a narrow screen the gap can scroll out of sight. Then the page covers the world, and the world's labels are put away. */
  const gap = $("window").getBoundingClientRect();
  const open = wide() || Math.min(innerHeight, gap.bottom) - Math.max(0, gap.top) >= 48;
  $("labels").dataset.covered = String(!open);
  const plan = $("plan");
  if (!plan.hidden) {
    plan.style.top = `${free.top}px`;
    plan.style.bottom = `${free.bottom}px`;
    plan.style.left = `${free.left}px`;
  }
}

/* ---------- boot ---------- */

async function readBytes(path) {
  const response = await fetch(path, { cache: "no-cache" });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

function wire() {
  $("inspector-close").addEventListener("click", () => { showInspector(null); view.select(state.here); });
  $("mode").addEventListener("click", () => {
    $("audit").open = true;
    $("audit").scrollIntoView({ block: "nearest", behavior: reducedMotion ? "auto" : "smooth" });
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !$("inspector").hidden) { showInspector(null); view.select(state.here); }
  });
  /* The page scrolls over the world, so the wheel belongs to the page. Hold Ctrl or Command to zoom the scene. */
  document.addEventListener("wheel", (event) => { if (event.target === $("stage") && !event.ctrlKey && !event.metaKey) event.stopPropagation(); }, { capture: true });
  /* The free part of the window moves when the window is resized, when the page scrolls on a narrow screen, and when a block opens. */
  let pending = 0;
  const follow = () => { if (!pending) pending = requestAnimationFrame(() => { pending = 0; syncInsets(true); }); };
  window.addEventListener("resize", follow);
  window.addEventListener("scroll", () => { if (!wide()) follow(); }, { passive: true });
  $("audit").addEventListener("toggle", follow);
}

/* Where this host stands in the world: its own chamber when it has one, otherwise its gate on the host ring. */
function standHere(manifest) {
  const plan = view.plan;
  if (!plan) return;
  const entry = (manifest.hosts || []).find((x) => x.host === state.host.name);
  const owner = entry ? repoName(entry.owner_repo) : "";
  const chamber = plan.chambers.find((c) => String(c.name).toLowerCase() === owner);
  state.here = chamber || plan.hosts.find((x) => x.name === state.host.name) || null;
  if (state.here) view.select(state.here);
}

/*
 * Starts a host page. host is { name, role, instrument }:
 *   name        the host's own address, for example "status.verifrax.net"
 *   role        the role word of its surface.host.json
 *   instrument  async (context) => void: builds the host's controls and wires its function
 * The context gives the instrument the parts above, the proof library, the signed snapshot once the gate has read it,
 * and the world, so that real work can be shown in it.
 */
export async function start(host) {
  if (!host || typeof host.name !== "string" || typeof host.instrument !== "function") throw new Error("start() needs a host with a name and an instrument");
  state.host = host;
  wire();

  let release;
  const system = new Promise((resolve) => { release = resolve; });
  const context = {
    ui, Proof,
    host: host.name,
    role: host.role,
    controls: $("instrument-controls"),
    system,
    world: () => view,
    /* Puts the world's mark back on this host after an instrument has pointed at something else. */
    home: () => view.select(state.here)
  };
  const instrument = Promise.resolve()
    .then(() => host.instrument(context))
    .then(() => { document.documentElement.dataset.controls = "ready"; })
    .catch((error) => { showError(explain(error)); document.documentElement.dataset.controls = "failed"; });

  let gate;
  try {
    gate = await evaluateGate({ readBytes, dataBase: DATA_BASE, assetBase: ASSET_BASE });
  } catch (error) {
    gate = {
      mode: BLOCKED, failed: [], documents: null, keyFingerprint: null, projectionId: "unknown",
      checks: [{ id: "gate", level: "integrity", status: "fail", text: "The projection gate could not run.", detail: explain(error) }]
    };
  }
  state.gate = gate;
  renderGate();

  const manifest = gate.documents && gate.documents.manifest;
  const trusted = gate.mode !== BLOCKED && manifest && Array.isArray(manifest.chambers);
  if (manifest && Array.isArray(manifest.chambers)) {
    state.manifest = manifest;
    const options = { canvas: $("stage"), labelLayer: $("labels"), manifest, mode: gate.mode, reducedMotion, onPick: showInspector, onStage() {} };
    try {
      const { createScene } = await import("./assets/scene.js");
      view = createScene(options);
      state.renderer = "webgl";
    } catch (error) {
      $("stage").hidden = true;
      $("labels").replaceChildren();
      view = createPlan({ container: $("plan"), manifest, mode: gate.mode, onPick: showInspector });
      state.renderer = "plan";
      state.rendererNote = explain(error);
    }
    standHere(manifest);
    /* The names of the other hosts and of the paid layer are taken from the snapshot only when its signature holds. */
    if (trusted) {
      state.offer = await readOffer();
      renderSystem(manifest);
      renderPaid(manifest);
    }
  } else {
    $("stage").hidden = true;
    $("plan").replaceChildren(h("p", { class: "plan-caption" }, "NO PROJECTION DATA COULD BE READ, SO NOTHING IS DRAWN. THE INSTRUMENT ON THIS PAGE STILL WORKS."));
    $("plan").hidden = false;
  }
  release({ mode: gate.mode, trusted: Boolean(trusted), manifest: trusted ? manifest : null, offer: trusted ? state.offer : null });
  syncInsets(true);
  document.documentElement.dataset.renderer = state.renderer;
  await instrument;
  syncInsets(true);
  document.documentElement.dataset.ready = "true";
}

/* Read-only window into the page for checks, agents and the curious. */
window.verifrax = Object.freeze({
  system: VERSION,
  world: WORLD,
  host: () => (state.host ? state.host.name : null),
  role: () => (state.host ? state.host.role : null),
  mode: () => (state.gate ? state.gate.mode : "pending"),
  gate: () => (state.gate ? state.gate.checks.map((c) => ({ ...c })) : []),
  renderer: () => state.renderer,
  rendererNote: () => state.rendererNote,
  census: () => view.census(),
  expected: () => (state.manifest ? expectedCensus(state.manifest) : null),
  appearance: () => view.appearance(),
  here: () => (state.here ? { kind: state.here.kind, name: state.here.name } : null),
  result: () => (state.report ? JSON.parse(JSON.stringify(state.report)) : null),
  /* true when the result on the page is one the visitor asked for */
  asked: () => state.asked,
  offer: () => (state.offer ? JSON.parse(JSON.stringify(state.offer)) : null)
});
