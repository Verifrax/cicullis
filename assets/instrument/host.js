/*
 * cicullis.verifrax.net: what this host does.
 *
 * It answers one question: what may pass? It publishes the gate's exit-code contract, its default profile
 * and the way to put the gate in a repository, and looks any of them up.
 * It is a reference. No gate runs on this page and nothing is enforced from it.
 */
import { start } from "../system/system.js";

const R = "assets/instrument/records/";
const SOURCE = "https://github.com/Verifrax/cicullis/blob/main/";

start({
  name: "cicullis.verifrax.net",
  role: "enforcement",
  async instrument({ ui, controls }) {
    const { h } = ui;
    const [codes, profile, action] = await Promise.all([ui.readJson(`${R}FAILURE_CODES.json`), ui.readOwn(`${R}default.profile`), ui.readOwn(`${R}action.yml`)]);
    const contract = codes.json.contract || {};
    const settings = profile.text.split("\n").map((line) => /^\s*([A-Z_.]+)\s*=\s*(.+?)\s*$/.exec(line)).filter(Boolean).map((m) => [m[1], m[2]]);
    const pick = (re) => ((re.exec(action.text) || [])[1] || "").trim();
    const gate = { name: pick(/^name:\s*(.+)$/m), description: pick(/^description:\s*"(.+)"$/m), modes: pick(/description:\s*"(pass\|enforce)"/), fallback: pick(/default:\s*"(.+)"/) };
    const snippet = `- uses: Verifrax/${gate.name}@<COMMIT_SHA>\n  with:\n    mode: enforce`;

    const entries = [
      ...Object.entries(codes.json.codes || {}).map(([number, entry]) => ({
        id: number, kind: "exit code", title: `Exit ${number} · ${entry.meaning}`, summary: entry.description, search: `${number} ${entry.meaning} ${entry.description}`,
        view: () => ({
          verdict: { kicker: `Exit code ${number}`, word: entry.meaning.replace(/_/g, " "), tone: number === "0" ? "proven" : "failed", line: `${entry.description}. ${number === "0" ? "The workflow continues." : "The workflow stops."}` },
          facts: [["Code", number], ["Meaning", entry.meaning], ["Contract version", contract.version_locked], ["May this meaning change", contract.meaning_changes_allowed ? "yes" : "no: the contract is immutable"]],
          raw: entry, source: `${SOURCE}FAILURE_CODES.json`, report: { code: Number(number), meaning: entry.meaning, pass: number === "0" }
        })
      })),
      {
        id: "default-profile", kind: "profile", title: "Default profile", summary: `Profile · ${settings.length} settings · ${(settings.find(([k]) => k === "PROFILE_MODE") || [])[1] || ""}`, search: profile.text,
        view: () => ({
          verdict: { kicker: "Gate profile", word: (settings.find(([k]) => k === "PROFILE_MODE") || [, "PROFILE"])[1], tone: "self", line: "What the gate holds a repository to when no other profile is given." },
          facts: settings.slice(0, 14),
          raw: profile.text, source: `${SOURCE}profiles/default.profile`, report: { settings: settings.length }
        })
      },
      {
        id: "action", kind: "action", title: "Put the gate in a repository", summary: `GitHub Action · ${gate.description}`, search: `${action.text} workflow github action install use`,
        view: () => ({
          verdict: { kicker: "GitHub Action", word: gate.name.toUpperCase(), tone: "self", line: gate.description },
          facts: [["Input", `mode: ${gate.modes} (default ${gate.fallback})`], ["On pass", "exit 0, the workflow continues"], ["On failure", "a non-zero exit code from the contract, the workflow stops"], ["Pin", "to a commit, not to a branch"]],
          body: [ui.code(snippet), h("div", { class: "actions" }, ui.copyButton("Copy the step", () => snippet, "copy-step"))],
          raw: action.text, source: `${SOURCE}action.yml`, report: { action: gate.name, modes: gate.modes, default: gate.fallback, step: snippet }
        })
      }
    ];
    ui.catalog({ controls, entries, label: "Search the gate's records", placeholder: "Type an exit code, or search" });
    controls.append(ui.note(String(Object.keys(codes.json.codes || {}).length), " exit codes, one profile and the action are published here."));
  }
});
