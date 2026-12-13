/*
 * VERIFRAX projection gate.
 *
 * Decides how much of the 3D projection may be shown, from evidence only:
 *
 *   FULL_OBSERVATORY    every check passed
 *   SAFE_PROJECTION     the signed data is intact, but something it attests
 *                       cannot be confirmed here; authority is visually reduced
 *   BLOCKED_PROJECTION  the signed data is missing, altered, or signed by a
 *                       key other than the pinned one; structure only
 *
 * The scene asks this module and obeys the answer. Nothing else may set the mode.
 * Runs unchanged in a browser and in Node 20+.
 */

import { canonical, sha256Hex, utf8 } from "./proof.js";

export const FULL = "FULL_OBSERVATORY";
export const SAFE = "SAFE_PROJECTION";
export const BLOCKED = "BLOCKED_PROJECTION";

/* SHA-256 of the projection key (SPKI DER). Also published outside this site. */
export const PINNED_KEY_FINGERPRINT = "8d2bf624829322e075b4afca900f97c88b4b5ba5729a307ce2bf32661933ff7b";

export const FILES = Object.freeze({
  manifest: "verifrax-observatory.json",
  receipt: "projection-receipt.json",
  ledger: "projection-ledger.json",
  attestation: "projection-attestation.json",
  publicKey: "projection-public-key.json"
});

const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

function pemToBytes(pem) {
  const body = String(pem).replace(/-----(BEGIN|END) PUBLIC KEY-----/g, "").replace(/\s+/g, "");
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function base64ToBytes(text) {
  const binary = atob(String(text));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function verifyEd25519(spki, signature, payload) {
  const subtle = globalThis.crypto && globalThis.crypto.subtle;
  if (!subtle) return "unsupported";
  let key;
  try {
    key = await subtle.importKey("spki", spki, { name: "Ed25519" }, false, ["verify"]);
  } catch {
    try {
      await subtle.generateKey({ name: "Ed25519" }, false, ["sign", "verify"]);
      return "invalid";
    } catch {
      return "unsupported";
    }
  }
  return (await subtle.verify({ name: "Ed25519" }, key, signature, payload)) ? "valid" : "invalid";
}

/*
 * evaluateGate({ readBytes, dataBase, assetBase })
 *
 * readBytes(path) resolves to a Uint8Array, or rejects when the file is absent.
 * dataBase is the folder holding the five projection files.
 * assetBase is the folder that attested asset paths are relative to.
 */
export async function evaluateGate({ readBytes, dataBase = "", assetBase = "", pinnedFingerprint = PINNED_KEY_FINGERPRINT }) {
  const checks = [];
  const add = (id, level, status, text, detail) => {
    checks.push({ id, level, status, text, detail: detail || "" });
    return status === "pass";
  };
  const result = (mode, extra = {}) => ({
    mode,
    checks,
    failed: checks.filter((item) => item.status === "fail"),
    projectionId: extra.projectionId || "unknown",
    keyFingerprint: extra.keyFingerprint || null,
    documents: extra.documents || null,
    generatedAt: extra.generatedAt || null
  });

  const docs = {};
  try {
    for (const [name, file] of Object.entries(FILES)) {
      const bytes = await readBytes(dataBase + file);
      docs[name] = { bytes, json: JSON.parse(new TextDecoder().decode(bytes)) };
    }
    add("files", "integrity", "pass", "All five projection files are present.");
  } catch (error) {
    add("files", "integrity", "fail", "A projection file is missing or unreadable.", error && error.message ? error.message : String(error));
    return result(BLOCKED);
  }

  const manifest = docs.manifest.json;
  const receipt = docs.receipt.json;
  const ledger = docs.ledger.json;
  const attestation = docs.attestation.json;
  const publicKey = docs.publicKey.json;
  const subject = attestation.subject || {};

  add("declared_type", "integrity",
    attestation.attestation_type === "VERIFRAX_OBSERVATORY_PROJECTION_ATTESTATION" &&
    attestation.projection_type === "DERIVED_PROJECTION" &&
    attestation.truth_warning === "NOT_TRUTH_SOURCE" ? "pass" : "fail",
    "The attestation declares itself a derived projection, not a truth source.");

  const hashes = {
    manifest: `sha256:${await sha256Hex(docs.manifest.bytes)}`,
    receipt: `sha256:${await sha256Hex(docs.receipt.bytes)}`,
    ledger: `sha256:${await sha256Hex(docs.ledger.bytes)}`
  };
  add("manifest_hash", "integrity", subject.manifest_sha256 === hashes.manifest ? "pass" : "fail", "The manifest is byte-for-byte the one that was signed.");
  add("receipt_hash", "integrity", subject.receipt_sha256 === hashes.receipt ? "pass" : "fail", "The receipt is byte-for-byte the one that was signed.");
  add("ledger_hash", "integrity", subject.ledger_sha256 === hashes.ledger ? "pass" : "fail", "The ledger is byte-for-byte the one that was signed.");

  const entry = Array.isArray(ledger.entries) ? ledger.entries.find((item) => item.projection_id === attestation.projection_id) : null;
  const entryHash = entry ? `sha256:${await sha256Hex(utf8(canonical(entry)))}` : null;
  add("ledger_entry", "integrity", entry && subject.ledger_entry_sha256 === entryHash ? "pass" : "fail", "The ledger holds the signed entry for this projection.");

  add("id_alignment", "integrity",
    receipt.projection_id === attestation.projection_id && ledger.latest_projection_id === attestation.projection_id ? "pass" : "fail",
    "Receipt, ledger and attestation name the same projection.");

  const unsigned = { ...attestation };
  delete unsigned.signed_payload_sha256;
  delete unsigned.signature;
  const payload = utf8(canonical(unsigned));
  add("signed_payload", "integrity", attestation.signed_payload_sha256 === `sha256:${await sha256Hex(payload)}` ? "pass" : "fail", "The signed payload hash matches the attestation content.");

  let spki = null;
  let fingerprint = null;
  try {
    spki = pemToBytes(publicKey.public_key_pem);
    fingerprint = await sha256Hex(spki);
  } catch {
    spki = null;
  }
  add("key_pin", "integrity", fingerprint === pinnedFingerprint ? "pass" : "fail",
    "The public key is the pinned projection key.", fingerprint ? `sha256 ${fingerprint}` : "key unreadable");

  let signature = "invalid";
  if (spki) {
    try {
      signature = await verifyEd25519(spki, base64ToBytes(attestation.signature), payload);
    } catch {
      signature = "invalid";
    }
  }
  add("signature", signature === "unsupported" ? "evidence" : "integrity",
    signature === "valid" ? "pass" : signature === "unsupported" ? "unknown" : "fail",
    "The Ed25519 signature over the attestation verifies.",
    signature === "unsupported" ? "This browser cannot check Ed25519 signatures." : "");

  const repos = Array.isArray(manifest.repositories) ? manifest.repositories : [];
  const gates = repos.filter((repo) => repo.visual_class === "front_gate");
  const admissorium = repos.find((repo) => repo.name === "ADMISSORIUM");
  add("front_gate", "integrity",
    gates.length === 1 && admissorium && admissorium.visual_class === "front_gate" &&
    admissorium.sovereign_chamber === false && admissorium.truth_owner === false ? "pass" : "fail",
    "ADMISSORIUM is the single front gate, not a chamber and not a truth owner.");

  add("declared_permission", "integrity",
    receipt.render_permission === FULL && attestation.render_permission === FULL ? "pass" : "fail",
    "Receipt and attestation both declare full render permission.");

  const counts = receipt.object_counts || {};
  const governed = repos.length - gates.length;
  const chambers = Array.isArray(manifest.chambers) ? manifest.chambers.length : 0;
  const hosts = Array.isArray(manifest.hosts) ? manifest.hosts.length : 0;
  const countsOk = counts.governed_repositories === governed && counts.sovereign_chambers === chambers && counts.host_gates === hosts;
  add("counts", "evidence", countsOk ? "pass" : "fail",
    "The signed receipt's counts match what the manifest contains.",
    `manifest: ${governed} governed repositories + ${gates.length} front gate, ${chambers} chambers, ${hosts} hosts; ` +
    `receipt: ${counts.governed_repositories} repositories, ${counts.sovereign_chambers} chambers, ${counts.host_gates} hosts`);

  {
    const attested = attestation.asset_hashes && typeof attestation.asset_hashes === "object" ? attestation.asset_hashes : {};
    const problems = [];
    for (const [path, expected] of Object.entries(attested)) {
      const want = String(expected).replace(/^sha256:/, "");
      if (want === EMPTY_SHA256) {
        /* The hash of zero bytes. Whatever was signed, it was not a real asset. */
        problems.push(`${path}: attested with the hash of an empty file`);
        continue;
      }
      let got = null;
      try {
        got = await sha256Hex(await readBytes(assetBase + path));
      } catch {
        got = null;
      }
      if (got === null) problems.push(`${path}: not served`);
      else if (got !== want) problems.push(`${path}: differs from the attested hash`);
    }
    add("attested_assets", "evidence", problems.length ? "fail" : "pass",
      "Every asset the attestation names is served and matches its hash.",
      problems.length ? problems.join("; ") : `${Object.keys(attested).length} assets checked`);
  }

  const integrityFailed = checks.some((item) => item.level === "integrity" && item.status === "fail");
  const evidenceOpen = checks.some((item) => item.level === "evidence" && item.status !== "pass");
  const mode = integrityFailed ? BLOCKED : evidenceOpen ? SAFE : FULL;

  return result(mode, {
    projectionId: attestation.projection_id,
    keyFingerprint: fingerprint,
    documents: { manifest, receipt, attestation },
    generatedAt: receipt.generated_at || manifest.generated_at || null
  });
}
