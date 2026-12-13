/*
 * VERIFRAX proof library: verifrax.proof.v1
 *
 * One file, no dependencies. Runs unchanged in a browser and in Node 20+.
 * A proof says: "the holder of this key signed this exact SHA-256 at this
 * (self-declared) time". It does not say who the holder is.
 *
 * Canonical form: object keys sorted, no whitespace, scalars as JSON.stringify
 * writes them. This is the same canonical form the projection attestation uses.
 */

export const SCHEMA = "verifrax.proof.v1";
export const KEY_FORMAT = "verifrax.key.v1";
/* Where a holder of the bare JSON can go to check it. It must be a page that really verifies. */
export const VERIFY_REFERENCE = "https://www.verifrax.net/next/";
export const ALGORITHMS = Object.freeze(["Ed25519", "ECDSA-P256-SHA256"]);
export const VERDICTS = Object.freeze(["PASS", "FAIL", "INDETERMINATE", "CONTRADICTED"]);
export const STAGES = Object.freeze([
  "claim", "admissibility", "authority", "execution", "receipt",
  "verification", "recognition", "recourse", "permanence"
]);

const SHARE_LIMIT = 8192;
const TOP_LEVEL_KEYS = ["artifact", "claim", "schema", "signature", "signer", "verification"];
const HEX64 = /^[0-9a-f]{64}$/;
const B64U = /^[A-Za-z0-9_-]+$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

function subtle() {
  const c = globalThis.crypto;
  if (!c || !c.subtle) throw new Error("E_NO_WEBCRYPTO");
  return c.subtle;
}

/* ---------- encoding ---------- */

export function canonical(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => {
      if (value[key] === undefined) throw new Error("E_CANONICAL_UNDEFINED");
      return `${JSON.stringify(key)}:${canonical(value[key])}`;
    }).join(",")}}`;
  }
  if (typeof value === "number" && !Number.isFinite(value)) throw new Error("E_CANONICAL_NUMBER");
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  throw new Error("E_CANONICAL_TYPE");
}

export function utf8(text) {
  return new TextEncoder().encode(text);
}

export function bytesToHex(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) out += bytes[i].toString(16).padStart(2, "0");
  return out;
}

export function b64uEncode(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64uDecode(text) {
  if (typeof text !== "string" || !B64U.test(text)) throw new Error("E_BASE64URL");
  const padded = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/* ---------- SHA-256 ---------- */

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);

/* Incremental SHA-256, for files too large to hold in memory at once. */
export class Sha256 {
  constructor() {
    this.h = new Uint32Array([
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
    ]);
    this.block = new Uint8Array(64);
    this.fill = 0;
    this.length = 0;
    this.w = new Uint32Array(64);
    this.done = false;
  }

  compress(data, offset) {
    const w = this.w;
    const h = this.h;
    for (let i = 0; i < 16; i += 1) {
      const j = offset + i * 4;
      w[i] = ((data[j] << 24) | (data[j + 1] << 16) | (data[j + 2] << 8) | data[j + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i += 1) {
      const a = w[i - 15];
      const b = w[i - 2];
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
    for (let i = 0; i < 64; i += 1) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g; g = f; f = e;
      e = (d + t1) >>> 0;
      d = c; c = b; b = a;
      a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0; h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0;
  }

  update(data) {
    if (this.done) throw new Error("E_SHA256_FINISHED");
    const n = data.length;
    let p = 0;
    this.length += n;
    if (this.fill > 0) {
      const take = Math.min(64 - this.fill, n);
      this.block.set(data.subarray(0, take), this.fill);
      this.fill += take;
      p = take;
      if (this.fill < 64) return this;
      this.compress(this.block, 0);
      this.fill = 0;
    }
    while (p + 64 <= n) {
      this.compress(data, p);
      p += 64;
    }
    if (p < n) {
      this.block.set(data.subarray(p), 0);
      this.fill = n - p;
    }
    return this;
  }

  digest() {
    if (this.done) throw new Error("E_SHA256_FINISHED");
    const bits = this.length * 8;
    const tail = new Uint8Array((this.fill < 56 ? 56 : 120) - this.fill + 8);
    tail[0] = 0x80;
    const view = new DataView(tail.buffer);
    view.setUint32(tail.length - 8, Math.floor(bits / 4294967296));
    view.setUint32(tail.length - 4, bits >>> 0);
    const total = this.length;
    this.update(tail);
    this.length = total;
    this.done = true;
    const out = new Uint8Array(32);
    const outView = new DataView(out.buffer);
    for (let i = 0; i < 8; i += 1) outView.setUint32(i * 4, this.h[i]);
    return out;
  }
}

export async function sha256Hex(bytes) {
  const digest = await subtle().digest("SHA-256", bytes);
  return bytesToHex(new Uint8Array(digest));
}

/*
 * Hash a File or Blob. Small inputs use the platform digest. Large ones are
 * read in slices so a multi-gigabyte file never has to fit in memory.
 */
export async function sha256File(blob, onProgress) {
  const size = blob.size;
  const NATIVE_LIMIT = 32 * 1024 * 1024;
  const SLICE = 8 * 1024 * 1024;
  if (size <= NATIVE_LIMIT) {
    const hex = await sha256Hex(new Uint8Array(await blob.arrayBuffer()));
    if (onProgress) onProgress(1);
    return hex;
  }
  const hash = new Sha256();
  for (let offset = 0; offset < size; offset += SLICE) {
    const part = new Uint8Array(await blob.slice(offset, Math.min(size, offset + SLICE)).arrayBuffer());
    hash.update(part);
    if (onProgress) onProgress(Math.min(1, (offset + part.length) / size));
  }
  return bytesToHex(hash.digest());
}

/* ---------- keys ---------- */

function algorithmParams(alg) {
  if (alg === "Ed25519") {
    return { generate: { name: "Ed25519" }, use: { name: "Ed25519" }, publicLength: 32 };
  }
  if (alg === "ECDSA-P256-SHA256") {
    return {
      generate: { name: "ECDSA", namedCurve: "P-256" },
      use: { name: "ECDSA", hash: "SHA-256" },
      publicLength: 65
    };
  }
  throw new Error("E_ALG_UNKNOWN");
}

export async function supportsAlgorithm(alg) {
  try {
    await subtle().generateKey(algorithmParams(alg).generate, false, ["sign", "verify"]);
    return true;
  } catch {
    return false;
  }
}

export async function describeKeyPair(keyPair, alg) {
  const raw = new Uint8Array(await subtle().exportKey("raw", keyPair.publicKey));
  return {
    alg,
    privateKey: keyPair.privateKey,
    publicKey: keyPair.publicKey,
    public_key: b64uEncode(raw),
    key_id: await sha256Hex(raw)
  };
}

/* The private key is created non-extractable: it can sign, it cannot be read out. */
export async function generateSigner(preferred) {
  const order = preferred ? [preferred] : ALGORITHMS;
  for (const alg of order) {
    try {
      const pair = await subtle().generateKey(algorithmParams(alg).generate, false, ["sign", "verify"]);
      return describeKeyPair(pair, alg);
    } catch {
      /* try the next algorithm */
    }
  }
  throw new Error("E_NO_SIGNING_ALGORITHM");
}

/*
 * For command lines and pipelines, where a key has to live in a secret store.
 * The browser never uses these: its key stays non-extractable.
 */
export async function generateStoredKey(preferred) {
  const order = preferred ? [preferred] : ALGORITHMS;
  for (const alg of order) {
    let pair;
    try {
      pair = await subtle().generateKey(algorithmParams(alg).generate, true, ["sign", "verify"]);
    } catch {
      continue;
    }
    const raw = new Uint8Array(await subtle().exportKey("raw", pair.publicKey));
    const pkcs8 = new Uint8Array(await subtle().exportKey("pkcs8", pair.privateKey));
    return { format: KEY_FORMAT, alg, key_id: await sha256Hex(raw), public_key: b64uEncode(raw), private_key: b64uEncode(pkcs8) };
  }
  throw new Error("E_NO_SIGNING_ALGORITHM");
}

export async function importSigner(stored) {
  if (!isPlainObject(stored) || stored.format !== KEY_FORMAT || !ALGORITHMS.includes(stored.alg)) throw new Error("E_KEY_FILE");
  const params = algorithmParams(stored.alg);
  let privateKey;
  let publicKey;
  let raw;
  try {
    raw = b64uDecode(stored.public_key);
    privateKey = await subtle().importKey("pkcs8", b64uDecode(stored.private_key), params.generate, false, ["sign"]);
    publicKey = await subtle().importKey("raw", raw, params.generate, true, ["verify"]);
  } catch {
    throw new Error("E_KEY_FILE");
  }
  const probe = utf8("verifrax key check");
  const signature = await subtle().sign(params.use, privateKey, probe);
  if (!(await subtle().verify(params.use, publicKey, signature, probe))) throw new Error("E_KEY_PAIR_MISMATCH");
  return { alg: stored.alg, privateKey, publicKey, public_key: stored.public_key, key_id: await sha256Hex(raw) };
}

/* ---------- seal ---------- */

function unsigned(proof) {
  const body = {};
  for (const key of Object.keys(proof)) if (key !== "signature") body[key] = proof[key];
  return body;
}

export function signedBytes(proof) {
  return utf8(canonical(unsigned(proof)));
}

export async function seal({ sha256, bytes, name, note, signer, now }) {
  if (!HEX64.test(String(sha256 || ""))) throw new Error("E_ARTIFACT_SHA256");
  if (!signer || !signer.privateKey) throw new Error("E_SIGNER");
  const artifact = { sha256 };
  if (Number.isSafeInteger(bytes) && bytes >= 0) artifact.bytes = bytes;
  if (typeof name === "string" && name) artifact.name = name.slice(0, 200);
  const claim = { type: "seal", created_at: (now instanceof Date ? now : new Date()).toISOString() };
  if (typeof note === "string" && note.trim()) claim.note = note.trim().slice(0, 500);
  const body = {
    schema: SCHEMA,
    artifact,
    claim,
    signer: { alg: signer.alg, public_key: signer.public_key, key_id: signer.key_id },
    verification: { reference: VERIFY_REFERENCE, method: "canonical-json+sha256+signature" }
  };
  const signature = await subtle().sign(algorithmParams(signer.alg).use, signer.privateKey, utf8(canonical(body)));
  return { ...body, signature: b64uEncode(new Uint8Array(signature)) };
}

/* ---------- verify ---------- */

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function onlyKeys(object, allowed) {
  return Object.keys(object).every((key) => allowed.includes(key));
}

/* Structure only. Returns a list of error codes, empty when the shape is valid. */
export function validateShape(proof) {
  const errors = [];
  if (!isPlainObject(proof)) return ["E_NOT_AN_OBJECT"];
  if (proof.schema !== SCHEMA) errors.push("E_SCHEMA");
  if (!onlyKeys(proof, TOP_LEVEL_KEYS)) errors.push("E_UNKNOWN_FIELD");

  const artifact = proof.artifact;
  if (!isPlainObject(artifact) || !HEX64.test(String(artifact.sha256 || ""))) errors.push("E_ARTIFACT_SHA256");
  else {
    if (!onlyKeys(artifact, ["sha256", "bytes", "name"])) errors.push("E_UNKNOWN_FIELD");
    if ("bytes" in artifact && !(Number.isSafeInteger(artifact.bytes) && artifact.bytes >= 0)) errors.push("E_ARTIFACT_BYTES");
    if ("name" in artifact && (typeof artifact.name !== "string" || artifact.name.length > 200)) errors.push("E_ARTIFACT_NAME");
  }

  const claim = proof.claim;
  if (!isPlainObject(claim) || typeof claim.type !== "string" || !claim.type) errors.push("E_CLAIM");
  else {
    if (!onlyKeys(claim, ["type", "created_at", "note"])) errors.push("E_UNKNOWN_FIELD");
    if (!ISO_UTC.test(String(claim.created_at || "")) || Number.isNaN(Date.parse(claim.created_at))) errors.push("E_CLAIM_TIME");
    if ("note" in claim && (typeof claim.note !== "string" || claim.note.length > 500)) errors.push("E_CLAIM_NOTE");
  }

  const signer = proof.signer;
  if (!isPlainObject(signer) || !ALGORITHMS.includes(signer.alg)) errors.push("E_SIGNER_ALG");
  else {
    if (!onlyKeys(signer, ["alg", "public_key", "key_id"])) errors.push("E_UNKNOWN_FIELD");
    let raw = null;
    try { raw = b64uDecode(signer.public_key); } catch { raw = null; }
    if (!raw || raw.length !== algorithmParams(signer.alg).publicLength) errors.push("E_SIGNER_KEY");
    if (!HEX64.test(String(signer.key_id || ""))) errors.push("E_SIGNER_KEY_ID");
  }

  const verification = proof.verification;
  if (!isPlainObject(verification) || typeof verification.reference !== "string" || !verification.reference.startsWith("https://")) {
    errors.push("E_VERIFICATION_REFERENCE");
  } else if (!onlyKeys(verification, ["reference", "method"])) errors.push("E_UNKNOWN_FIELD");

  let signature = null;
  try { signature = b64uDecode(proof.signature); } catch { signature = null; }
  if (!signature || signature.length !== 64) errors.push("E_SIGNATURE_FORMAT");

  return [...new Set(errors)];
}

async function checkSignature(proof) {
  const params = algorithmParams(proof.signer.alg);
  let key;
  try {
    key = await subtle().importKey("raw", b64uDecode(proof.signer.public_key), params.generate, false, ["verify"]);
  } catch {
    const supported = await supportsAlgorithm(proof.signer.alg);
    return supported ? "invalid" : "unsupported";
  }
  const ok = await subtle().verify(params.use, key, b64uDecode(proof.signature), signedBytes(proof));
  return ok ? "valid" : "invalid";
}

/*
 * Verify a proof, optionally against the artifact's SHA-256.
 *
 *   PASS           signature valid and the artifact matches
 *   INDETERMINATE  signature valid, artifact not supplied (or algorithm unavailable here)
 *   CONTRADICTED   signature valid, but this is not the artifact that was sealed
 *   FAIL           malformed, altered, or signed by a different key than stated
 *
 * `stages` maps the result onto the nine journey stages. A stage is "proven"
 * only when this function checked it. "self" means asserted by the signer and
 * not established. "none" means the proof does not claim it.
 */
export async function verify(proof, options = {}) {
  const issuers = Array.isArray(options.issuers) ? options.issuers : [];
  const supplied = options.sha256 === undefined || options.sha256 === null ? null : String(options.sha256);
  if (supplied !== null && !HEX64.test(supplied)) throw new Error("E_SUPPLIED_SHA256");
  const checks = [];
  const reasons = [];
  const add = (id, status, detail) => checks.push({ id, status, detail: detail || "" });
  let keyIdMatches = false;
  let signature = "invalid";
  let artifactState = "absent";

  const shapeErrors = validateShape(proof);
  add("shape", shapeErrors.length ? "fail" : "pass", shapeErrors.join(" "));
  if (shapeErrors.length) {
    reasons.push(...shapeErrors);
    return finish("FAIL");
  }

  keyIdMatches = (await sha256Hex(b64uDecode(proof.signer.public_key))) === proof.signer.key_id;
  add("key_id", keyIdMatches ? "pass" : "fail", keyIdMatches ? "" : "key_id is not the SHA-256 of the public key");
  if (!keyIdMatches) reasons.push("E_KEY_ID_MISMATCH");

  signature = await checkSignature(proof);
  add("signature", signature === "valid" ? "pass" : signature === "unsupported" ? "skip" : "fail",
    signature === "unsupported" ? `${proof.signer.alg} is not available in this runtime` : "");
  if (signature === "invalid") reasons.push("E_SIGNATURE");
  if (signature === "unsupported") reasons.push("ALGORITHM_UNAVAILABLE_HERE");

  if (supplied !== null) artifactState = supplied === proof.artifact.sha256 ? "match" : "mismatch";
  add("artifact", artifactState === "match" ? "pass" : artifactState === "mismatch" ? "fail" : "skip",
    artifactState === "absent" ? "artifact not supplied" : "");
  if (artifactState === "absent") reasons.push("ARTIFACT_NOT_SUPPLIED");
  if (artifactState === "mismatch") reasons.push("ARTIFACT_MISMATCH");

  if (!keyIdMatches || signature === "invalid") return finish("FAIL");
  if (signature === "unsupported") return finish("INDETERMINATE");
  if (artifactState === "mismatch") return finish("CONTRADICTED");
  if (artifactState === "absent") return finish("INDETERMINATE");
  return finish("PASS");

  function finish(verdict) {
    const shapeOk = shapeErrors.length === 0;
    const signatureOk = shapeOk && keyIdMatches && signature === "valid";
    const issuer = shapeOk ? issuers.find((entry) => entry && entry.key_id === proof.signer.key_id) : null;
    const stage = (id, state, text) => ({ id, state, text });
    const stages = [
      artifactState === "match" ? stage("claim", "proven", "This exact file was hashed here and matches the proof.")
        : artifactState === "mismatch" ? stage("claim", "failed", "This is not the file the proof was made for.")
          : stage("claim", "none", "No file supplied yet, so the file itself is unchecked."),
      shapeOk ? stage("admissibility", "proven", `The proof follows ${SCHEMA}.`)
        : stage("admissibility", "failed", "The proof is malformed."),
      !shapeOk || signature === "invalid" || !keyIdMatches ? stage("authority", "failed", "The stated signer did not sign this content.")
        : signature === "unsupported" ? stage("authority", "none", "The signature could not be checked in this runtime.")
          : issuer ? stage("authority", "proven", `Signed by a recognised issuer: ${issuer.name || issuer.key_id.slice(0, 12)}.`)
            : stage("authority", "self", "Signed by a self-declared key. Who holds it is not established."),
      stage("execution", "none", "A seal does not claim any governed execution."),
      signatureOk ? stage("receipt", "proven", "A signed proof exists and is intact.")
        : signature === "unsupported" ? stage("receipt", "none", "The proof could not be checked in this runtime.")
          : stage("receipt", "failed", "The proof was altered or is not genuine."),
      verdict === "PASS" ? stage("verification", "proven", "Signature and file hash both check out.")
        : verdict === "INDETERMINATE" ? stage("verification", "none", "Verification is incomplete.")
          : stage("verification", "failed", "Verification failed."),
      stage("recognition", "none", "Not claimed."),
      stage("recourse", "none", "Not claimed."),
      stage("permanence", "none", "Not archived by anyone. Keep the proof yourself.")
    ];
    return {
      verdict,
      reason_codes: reasons,
      checks,
      stages,
      signer: shapeOk ? {
        alg: proof.signer.alg,
        key_id: proof.signer.key_id,
        recognised: Boolean(issuer),
        name: issuer ? issuer.name || null : null
      } : null,
      artifact: shapeOk ? { ...proof.artifact } : null,
      claim: shapeOk ? { ...proof.claim } : null
    };
  }
}

/* ---------- sharing ---------- */

/* A proof is small enough to travel inside a link. The file never does. */
export function encodeShare(proof) {
  const text = b64uEncode(utf8(canonical(proof)));
  if (text.length > SHARE_LIMIT) throw new Error("E_SHARE_TOO_LARGE");
  return text;
}

export function decodeShare(text) {
  if (typeof text !== "string" || text.length > SHARE_LIMIT) throw new Error("E_SHARE_TOO_LARGE");
  return JSON.parse(new TextDecoder().decode(b64uDecode(text)));
}

export function parseProof(text) {
  if (typeof text !== "string" || text.length > 65536) throw new Error("E_PROOF_TOO_LARGE");
  const value = JSON.parse(text);
  if (!isPlainObject(value)) throw new Error("E_NOT_AN_OBJECT");
  return value;
}
