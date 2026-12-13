/*
 * VERIFRAX 3D front door.
 *
 * Built only from the projection manifest (see layout.js) and lit only as far
 * as the projection gate allows (see gate.js):
 *
 *   FULL_OBSERVATORY    solid, lit core; authority beams on every chamber
 *   SAFE_PROJECTION     structure shown, authority visibly reduced: no beams,
 *                       dim caps, core drawn as an open cage
 *   BLOCKED_PROJECTION  wireframe only
 *
 * Nothing here moves on a timer pretending to be activity. The bead that
 * travels the nine stages only exists while a real proof is being checked,
 * and each stage takes the state the verifier returned for it.
 */

import * as THREE from "../vendor/three.module.min.js";
import { layout, RADII } from "./layout.js";

export const FULL = "FULL_OBSERVATORY";
export const SAFE = "SAFE_PROJECTION";
export const BLOCKED = "BLOCKED_PROJECTION";

const TAU = Math.PI * 2;
const COLOR = {
  bg: 0x05090f, body: 0x13243c, bodyHi: 0x1c3554, edge: 0x73d0ff, edgeMuted: 0x7b8aa0, soft: 0x2b4466,
  glow: 0x8ce1ff, proven: 0x5ee2a0, self: 0xf2c46d, none: 0x5b6b82, failed: 0xff6b6b, idle: 0x2a3a52
};
const STATE = { proven: COLOR.proven, self: COLOR.self, none: COLOR.none, failed: COLOR.failed, idle: COLOR.idle };
const JOURNEY_SECONDS = 5.4;

const VIEWS = {
  overview: { target: [0, 1.2, 2.4], r: 32, phi: 1.08, theta: -0.7, span: 15.2, auto: true, labels: { chamber: true, front_gate: true, stage: false, core: false } },
  gate: { target: [0, 1.6, 12.5], r: 16, phi: 1.2, theta: 0.5, span: 6.5, labels: { chamber: false, front_gate: true, stage: true, core: false } },
  journey: { target: [0, 0.6, 0.4], r: 19, phi: 0.8, theta: 0, span: 6.6, rise: 1.5, labels: { chamber: false, front_gate: false, stage: true, core: false } },
  builder: { target: [0, 1.4, 4], r: 26, phi: 1.25, theta: -0.7, span: 12, labels: { chamber: true, front_gate: true, stage: false, core: false } },
  auditor: { target: [0, 0, 0], r: 44, phi: 0.14, phiShort: 0.98, theta: 0, span: 19.5, rise: 1, labels: { chamber: true, front_gate: true, stage: false, core: true } },
  buyer: { target: [0, 1.8, 0], r: 28, phi: 1.3, theta: 2.5, span: 12.5, labels: { chamber: true, front_gate: false, stage: false, core: false } },
  machine: { target: [0, 1.9, 5.5], r: 9.5, phi: 1.36, theta: Math.PI - 0.5, span: 3.2, labels: { chamber: false, front_gate: true, stage: true, core: false } }
};

function hashOf(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function groundTexture() {
  const s = 1024;
  const c = document.createElement("canvas");
  c.width = c.height = s;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grad.addColorStop(0, "#0e1c30");
  grad.addColorStop(0.42, "#08121f");
  grad.addColorStop(1, "#05090f");
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  g.strokeStyle = "rgba(115,208,255,0.055)";
  g.lineWidth = 1;
  for (let i = 0; i < 72; i += 1) {
    const a = (i / 72) * TAU;
    g.beginPath();
    g.moveTo(s / 2 + Math.cos(a) * s * 0.07, s / 2 + Math.sin(a) * s * 0.07);
    g.lineTo(s / 2 + Math.cos(a) * s * 0.5, s / 2 + Math.sin(a) * s * 0.5);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function haloTexture() {
  const s = 256;
  const c = document.createElement("canvas");
  c.width = c.height = s;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grad.addColorStop(0, "rgba(255,255,255,0.95)");
  grad.addColorStop(0.18, "rgba(170,225,255,0.5)");
  grad.addColorStop(0.5, "rgba(115,208,255,0.12)");
  grad.addColorStop(1, "rgba(115,208,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function circlePoints(radius, y, from = 0, to = TAU, steps = 160) {
  const pts = [];
  for (let i = 0; i <= steps; i += 1) {
    const a = from + ((to - from) * i) / steps;
    pts.push(new THREE.Vector3(Math.sin(a) * radius, y, Math.cos(a) * radius));
  }
  return pts;
}

export function createScene({ canvas, labelLayer, manifest, mode: initialMode = BLOCKED, reducedMotion = false, onPick = () => {}, onStage = () => {} }) {
  const plan = layout(manifest);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.25;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(COLOR.bg);
  scene.fog = new THREE.FogExp2(COLOR.bg, 0.0105); /* density follows the camera distance, see frame() */
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 500);

  scene.add(new THREE.HemisphereLight(0x9cc7ff, 0x05090f, 1.5));
  const sun = new THREE.DirectionalLight(0xd5e9ff, 1.7);
  sun.position.set(9, 22, 14);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0x6fa8ff, 1.0);
  fill.position.set(-12, 10, -16);
  scene.add(fill);
  const coreLight = new THREE.PointLight(COLOR.glow, 0, 46, 1.6);
  coreLight.position.set(0, 2.6, 0);
  scene.add(coreLight);

  /* ---- shared materials (the gate changes these, nothing else does) ---- */
  const matBody = new THREE.MeshStandardMaterial({ color: COLOR.body, metalness: 0.2, roughness: 0.58 });
  const matBodyHi = new THREE.MeshStandardMaterial({ color: COLOR.bodyHi, metalness: 0.2, roughness: 0.5 });
  const matEdge = new THREE.LineBasicMaterial({ color: COLOR.edge, transparent: true, opacity: 0.85 });
  const matEdgeSoft = new THREE.LineBasicMaterial({ color: COLOR.edge, transparent: true, opacity: 0.32 });
  const matRing = new THREE.LineBasicMaterial({ color: COLOR.edge, transparent: true, opacity: 0.16 });
  const matRail = new THREE.LineBasicMaterial({ color: COLOR.glow, transparent: true, opacity: 0.4 });
  const matArrow = new THREE.MeshBasicMaterial({ color: COLOR.glow, transparent: true, opacity: 0.7 });
  const matCap = new THREE.MeshStandardMaterial({ color: 0x0b1626, emissive: COLOR.glow, emissiveIntensity: 0 });
  const matTip = new THREE.MeshStandardMaterial({ color: 0x0b1626, emissive: COLOR.edge, emissiveIntensity: 0.5 });
  const matHost = new THREE.MeshStandardMaterial({ color: 0x10233a, emissive: COLOR.edge, emissiveIntensity: 0.55, metalness: 0.2, roughness: 0.5 });
  const matBeam = new THREE.MeshBasicMaterial({ color: COLOR.glow, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const matCore = new THREE.MeshStandardMaterial({ color: 0x0f2740, emissive: COLOR.glow, emissiveIntensity: 0, metalness: 0.1, roughness: 0.35, flatShading: true });
  const matStrip = new THREE.MeshStandardMaterial({ color: 0x0b1626, emissive: COLOR.glow, emissiveIntensity: 1.4 });
  const matScanField = new THREE.MeshBasicMaterial({ color: COLOR.glow, transparent: true, opacity: 0.05, side: THREE.DoubleSide, depthWrite: false });
  const matScanLine = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
  const matHit = new THREE.MeshBasicMaterial({ visible: false });
  const solids = [matBody, matBodyHi, matHost];

  /* ---- ground ---- */
  const ground = new THREE.Mesh(new THREE.CircleGeometry(36, 96), new THREE.MeshBasicMaterial({ map: groundTexture() }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  scene.add(ground);
  for (const radius of Object.values(RADII)) {
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(circlePoints(radius, 0.02)), matRing));
  }
  const starPositions = [];
  for (let i = 0; i < 520; i += 1) {
    const u = (hashOf(`s${i}`) % 10000) / 10000;
    const v = (hashOf(`t${i}`) % 10000) / 10000;
    const a = u * TAU;
    const elev = 0.06 + v * 1.35;
    const dist = 150 + (hashOf(`d${i}`) % 90);
    starPositions.push(Math.sin(a) * Math.cos(elev) * dist, Math.sin(elev) * dist, Math.cos(a) * Math.cos(elev) * dist);
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute("position", new THREE.Float32BufferAttribute(starPositions, 3));
  const stars = new THREE.Points(starGeometry, new THREE.PointsMaterial({ color: 0x8fa9c9, size: 1.4, sizeAttenuation: false, transparent: true, opacity: 0.55, fog: false }));
  scene.add(stars);

  /* ---- units: one group per thing the manifest names ---- */
  const units = new THREE.Group();
  scene.add(units);
  const pickables = [];
  const labels = [];

  function unit(item, extra = {}) {
    const g = new THREE.Group();
    g.position.set(item.x || 0, 0, item.z || 0);
    g.userData = { unit: true, kind: item.kind, id: item.id, item, ...extra };
    units.add(g);
    return g;
  }
  function hit(group, geometry, y) {
    const m = new THREE.Mesh(geometry, matHit);
    m.position.y = y;
    m.userData.group = group;
    group.add(m);
    pickables.push(m);
  }
  function label(item, anchor, cls, priority, text) {
    if (!labelLayer) return;
    const el = document.createElement("button");
    el.type = "button";
    el.className = `l3d l3d-${cls}`;
    el.textContent = text || item.name;
    el.addEventListener("click", () => select(item, true));
    labelLayer.appendChild(el);
    labels.push({ el, item, anchor, cls, priority, w: 0, h: 0, shown: false });
  }

  const hexGeometry = new THREE.CylinderGeometry(0.9, 1.1, 1, 6);
  const hexEdges = new THREE.EdgesGeometry(hexGeometry);
  const capGeometry = new THREE.CylinderGeometry(0.72, 0.72, 0.1, 6);
  const beamGeometry = new THREE.CylinderGeometry(0.04, 0.34, 1, 12, 1, true);
  const beams = [];
  plan.chambers.forEach((c, i) => {
    const namesake = manifest.system && c.name === manifest.system.name;
    const h = 4.1 + (i % 3) * 0.55 + (namesake ? 0.9 : 0);
    const g = unit(c, { height: h });
    const body = new THREE.Mesh(hexGeometry, namesake ? matBodyHi : matBody);
    body.scale.y = h;
    body.position.y = h / 2;
    const edges = new THREE.LineSegments(hexEdges, matEdge);
    edges.scale.y = h;
    edges.position.y = h / 2;
    const cap = new THREE.Mesh(capGeometry, matCap);
    cap.position.y = h + 0.06;
    const beam = new THREE.Mesh(beamGeometry, matBeam);
    beam.scale.y = 8;
    beam.position.y = h + 4.1;
    beam.visible = false;
    beam.userData.beam = true;
    beams.push(beam);
    g.add(body, edges, cap, beam);
    hit(g, new THREE.CylinderGeometry(1.5, 1.5, h + 1.2, 8), (h + 1.2) / 2);
    label(c, new THREE.Vector3(c.x, h + 0.75, c.z), "chamber", 2);
  });

  const boxGeometry = new THREE.BoxGeometry(0.46, 1, 0.46);
  const boxEdges = new THREE.EdgesGeometry(boxGeometry);
  const tipGeometry = new THREE.BoxGeometry(0.3, 0.05, 0.3);
  let gateGroup = null;
  let scanLine = null;
  for (const r of plan.repositories) {
    if (r.kind === "front_gate") {
      const g = unit(r);
      g.rotation.y = r.angle;
      const postGeometry = new THREE.BoxGeometry(0.5, 4.5, 0.5);
      for (const side of [-2.05, 2.05]) {
        const post = new THREE.Mesh(postGeometry, matBodyHi);
        post.position.set(side, 2.25, 0);
        const postEdges = new THREE.LineSegments(new THREE.EdgesGeometry(postGeometry), matEdge);
        postEdges.position.copy(post.position);
        g.add(post, postEdges);
      }
      const lintelGeometry = new THREE.BoxGeometry(4.6, 0.46, 0.56);
      const lintel = new THREE.Mesh(lintelGeometry, matBodyHi);
      lintel.position.y = 4.5;
      const lintelEdges = new THREE.LineSegments(new THREE.EdgesGeometry(lintelGeometry), matEdge);
      lintelEdges.position.y = 4.5;
      const strip = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.07, 0.6), matStrip);
      strip.position.y = 4.24;
      const field = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 4.2), matScanField);
      field.position.y = 2.12;
      scanLine = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.07), matScanLine);
      scanLine.visible = false;
      g.add(lintel, lintelEdges, strip, field, scanLine);
      hit(g, new THREE.BoxGeometry(5.2, 5.2, 1.6), 2.6);
      label(r, new THREE.Vector3(r.x, 5.5, r.z), "front_gate", 1, `${r.name} · FRONT GATE`);
      gateGroup = g;
      continue;
    }
    const h = 0.9 + (hashOf(r.name) % 9) * 0.1;
    const g = unit(r, { height: h });
    g.rotation.y = r.angle;
    const body = new THREE.Mesh(boxGeometry, matBody);
    body.scale.y = h;
    body.position.y = h / 2;
    const edges = new THREE.LineSegments(boxEdges, matEdgeSoft);
    edges.scale.y = h;
    edges.position.y = h / 2;
    const tip = new THREE.Mesh(tipGeometry, matTip);
    tip.position.y = h + 0.04;
    g.add(body, edges, tip);
    hit(g, new THREE.CylinderGeometry(0.85, 0.85, h + 1, 6), (h + 1) / 2);
  }

  const archGeometry = new THREE.TorusGeometry(0.64, 0.05, 8, 26, Math.PI);
  const sillGeometry = new THREE.BoxGeometry(1.6, 0.06, 0.34);
  for (const h of plan.hosts) {
    const g = unit(h);
    g.rotation.y = h.angle;
    const arch = new THREE.Mesh(archGeometry, matHost);
    arch.position.y = 0.05;
    const sill = new THREE.Mesh(sillGeometry, matBodyHi);
    sill.position.y = 0.03;
    g.add(arch, sill);
    hit(g, new THREE.CylinderGeometry(1.05, 1.05, 1.7, 8), 0.7);
  }

  const railGroup = new THREE.Group();
  scene.add(railGroup);
  const arrowGeometry = new THREE.ConeGeometry(0.13, 0.42, 10);
  for (const rail of plan.rails) {
    const g = new THREE.Group();
    g.userData = { unit: true, kind: "rail" };
    const a = new THREE.Vector3(rail.from.x, 0.07, rail.from.z);
    const b = new THREE.Vector3(rail.to.x, 0.07, rail.to.z);
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), matRail));
    const arrow = new THREE.Mesh(arrowGeometry, matArrow);
    arrow.position.lerpVectors(a, b, 0.58);
    arrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    g.add(arrow);
    railGroup.add(g);
  }

  /* ---- core ---- */
  const coreGroup = unit(plan.core);
  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.85, 0.5, 6), matBodyHi);
  pedestal.position.y = 0.25;
  const pedestalEdges = new THREE.LineSegments(new THREE.EdgesGeometry(pedestal.geometry), matEdge);
  pedestalEdges.position.y = 0.25;
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1.3, 1), matCore);
  core.position.y = 2.6;
  const cage = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1.72, 1)), matEdge);
  cage.position.y = 2.6;
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTexture(), blending: THREE.AdditiveBlending, transparent: true, opacity: 0, depthWrite: false }));
  halo.scale.set(11, 11, 1);
  halo.position.y = 2.6;
  coreGroup.add(pedestal, pedestalEdges, core, cage, halo);
  hit(coreGroup, new THREE.SphereGeometry(2.1, 12, 10), 2.4);
  label(plan.core, new THREE.Vector3(0, 4.9, 0), "core", 3);

  /* ---- the journey track: nine stages, lit only by real verification results ---- */
  const trackGroup = new THREE.Group();
  scene.add(trackGroup);
  const stageCount = plan.stages.length;
  const sweep = stageCount > 1 ? (TAU * (stageCount - 1)) / stageCount : 0;
  const entryLength = RADII.repositories - RADII.track;
  const pathLength = entryLength + RADII.track * sweep;
  const padAt = plan.stages.map((s, i) => (entryLength + RADII.track * ((TAU * i) / Math.max(1, stageCount))) / pathLength);
  function pathPoint(t, out) {
    const s = Math.min(1, Math.max(0, t)) * pathLength;
    if (s <= entryLength) return out.set(0, 0.55, RADII.repositories - s);
    const a = (s - entryLength) / RADII.track;
    return out.set(Math.sin(a) * RADII.track, 0.55, Math.cos(a) * RADII.track);
  }
  trackGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(circlePoints(RADII.track, 0.05, 0, sweep)), matRail));
  trackGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0.05, RADII.repositories), new THREE.Vector3(0, 0.05, RADII.track)
  ]), matRail));

  const padRing = new THREE.RingGeometry(0.36, 0.52, 30);
  const padDisc = new THREE.CircleGeometry(0.34, 24);
  const padColumn = new THREE.CylinderGeometry(0.05, 0.05, 1, 8, 1, true);
  const padBar = new THREE.BoxGeometry(0.72, 0.05, 0.1);
  const pads = plan.stages.map((s) => {
    const g = unit(s);
    const ring = new THREE.Mesh(padRing, new THREE.MeshBasicMaterial({ color: COLOR.idle, transparent: true, opacity: 0.7, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    const disc = new THREE.Mesh(padDisc, new THREE.MeshBasicMaterial({ color: COLOR.idle, transparent: true, opacity: 0.08, side: THREE.DoubleSide }));
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.05;
    const column = new THREE.Mesh(padColumn, new THREE.MeshBasicMaterial({ color: COLOR.idle, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    column.visible = false;
    const cross = new THREE.Group();
    const barMaterial = new THREE.MeshBasicMaterial({ color: COLOR.failed });
    const barA = new THREE.Mesh(padBar, barMaterial);
    barA.rotation.y = Math.PI / 4;
    const barB = new THREE.Mesh(padBar, barMaterial);
    barB.rotation.y = -Math.PI / 4;
    cross.add(barA, barB);
    cross.position.y = 0.12;
    cross.visible = false;
    g.add(ring, disc, column, cross);
    hit(g, new THREE.CylinderGeometry(0.85, 0.85, 1.4, 8), 0.6);
    label(s, new THREE.Vector3(s.x, 1.25, s.z), "stage", 2);
    return { group: g, ring, disc, column, cross, state: "idle", item: s };
  });

  function setPad(index, state) {
    const pad = pads[index];
    if (!pad) return;
    const color = STATE[state] === undefined ? COLOR.idle : STATE[state];
    pad.state = state;
    pad.ring.material.color.setHex(color);
    pad.ring.material.opacity = state === "idle" ? 0.7 : state === "none" ? 0.55 : 1;
    pad.disc.material.color.setHex(color);
    pad.disc.material.opacity = state === "proven" ? 0.6 : state === "self" ? 0.34 : state === "failed" ? 0.38 : 0.08;
    pad.column.visible = state === "proven" || state === "self";
    pad.column.material.color.setHex(color);
    pad.column.scale.y = state === "proven" ? 2.6 : 1.2;
    pad.column.position.y = pad.column.scale.y / 2;
    pad.cross.visible = state === "failed";
    const lab = labels.find((entry) => entry.item === pad.item);
    if (lab) lab.el.dataset.state = state;
  }

  const bead = new THREE.Group();
  const beadMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
  bead.add(new THREE.Mesh(new THREE.SphereGeometry(0.2, 20, 14), beadMaterial));
  const beadHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo.material.map, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.9, depthWrite: false }));
  beadHalo.scale.set(2.6, 2.6, 1);
  bead.add(beadHalo);
  bead.visible = false;
  scene.add(bead);
  const ghosts = [0.012, 0.024, 0.036, 0.048].map((lag, i) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.15 - i * 0.025, 12, 8), new THREE.MeshBasicMaterial({ color: COLOR.glow, transparent: true, opacity: 0.5 - i * 0.1 }));
    m.visible = false;
    m.userData.lag = lag;
    scene.add(m);
    return m;
  });

  const selectionRing = new THREE.Mesh(new THREE.RingGeometry(0.92, 1.0, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
  selectionRing.rotation.x = -Math.PI / 2;
  selectionRing.position.y = 0.09;
  selectionRing.visible = false;
  scene.add(selectionRing);

  /* ---- gate-controlled appearance ---- */
  let mode = initialMode;
  function applyMode(next) {
    mode = next === FULL || next === SAFE ? next : BLOCKED;
    const k = mode === FULL ? 1 : mode === SAFE ? 0.38 : 0;
    const blocked = mode === BLOCKED;
    for (const m of solids) m.wireframe = blocked;
    matEdge.color.setHex(blocked ? COLOR.edgeMuted : COLOR.edge);
    matEdge.opacity = blocked ? 0.4 : 0.85;
    matEdgeSoft.color.setHex(blocked ? COLOR.edgeMuted : COLOR.edge);
    matRing.opacity = blocked ? 0.08 : 0.16;
    matRail.opacity = 0.14 + 0.4 * k;
    matArrow.opacity = 0.2 + 0.6 * k;
    matCap.emissiveIntensity = 2.1 * k;
    matTip.emissiveIntensity = blocked ? 0 : 0.5;
    matHost.emissiveIntensity = blocked ? 0 : 0.55;
    matStrip.emissiveIntensity = blocked ? 0 : 1.4;
    matCore.wireframe = mode !== FULL;
    matCore.emissiveIntensity = mode === FULL ? 1.9 : mode === SAFE ? 0.5 : 0;
    core.visible = !blocked;
    halo.material.opacity = 0.9 * k;
    coreLight.intensity = 260 * k;
    matBeam.opacity = mode === FULL ? 0.17 : 0;
    for (const beam of beams) beam.visible = mode === FULL;
    canvas.dataset.mode = mode;
  }
  applyMode(mode);

  /* ---- camera ---- */
  const size = { w: 1, h: 1 };
  const inset = { top: 0, right: 0, bottom: 0, left: 0 };
  const insetGoal = { top: 0, right: 0, bottom: 0, left: 0 };
  const cam = { theta: VIEWS.overview.theta, phi: VIEWS.overview.phi, r: VIEWS.overview.r, target: new THREE.Vector3(...VIEWS.overview.target) };
  const goal = { theta: cam.theta, phi: cam.phi, r: cam.r, target: cam.target.clone() };
  const labelSets = { ...VIEWS.overview.labels };
  let viewName = "overview";
  let lastInteraction = -1e9;
  let userZoom = 1;

  const usable = () => ({
    w: Math.max(120, size.w - insetGoal.left - insetGoal.right),
    h: Math.max(120, size.h - insetGoal.top - insetGoal.bottom)
  });
  /* A view meant to be seen from above tilts down when the free area is a short, wide strip. */
  const viewPhi = (view) => (view.phiShort && usable().h < usable().w * 0.8 ? view.phiShort : view.phi);
  function fittedRadius(view) {
    const area = usable();
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const byWidth = view.span / (tanV * (area.w / size.h));
    const vertical = view.span * Math.max(0.3, Math.cos(viewPhi(view))) + (view.rise === undefined ? 3.2 : view.rise);
    const byHeight = vertical / (tanV * (area.h / size.h));
    return Math.max(view.r, byWidth, byHeight);
  }
  function focus(name, { immediate = false } = {}) {
    const view = VIEWS[name] || VIEWS.overview;
    viewName = VIEWS[name] ? name : "overview";
    userZoom = 1;
    goal.target.set(...view.target);
    goal.phi = viewPhi(view);
    goal.r = fittedRadius(view);
    let d = (view.theta - cam.theta) % TAU;
    if (d > Math.PI) d -= TAU;
    if (d < -Math.PI) d += TAU;
    goal.theta = cam.theta + d;
    Object.assign(labelSets, view.labels);
    if (immediate || reducedMotion) {
      cam.theta = goal.theta;
      cam.phi = goal.phi;
      cam.r = goal.r;
      cam.target.copy(goal.target);
    }
  }
  function setInsets(next, { immediate = false } = {}) {
    Object.assign(insetGoal, next);
    if (immediate || reducedMotion) Object.assign(inset, insetGoal);
    if (VIEWS[viewName].phiShort) goal.phi = viewPhi(VIEWS[viewName]);
    goal.r = fittedRadius(VIEWS[viewName]) * userZoom;
  }
  function resize() {
    const w = Math.max(1, canvas.clientWidth);
    const h = Math.max(1, canvas.clientHeight);
    if (w === size.w && h === size.h) return;
    size.w = w;
    size.h = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w < h ? 54 : 40;
    goal.r = fittedRadius(VIEWS[viewName]) * userZoom;
    for (const lab of labels) lab.w = 0;
  }

  /* ---- input: drag to orbit, pinch or wheel to zoom, tap to inspect ---- */
  const pointers = new Map();
  let pinchDistance = 0;
  let tap = null;
  const touched = () => { lastInteraction = performance.now(); };
  function zoomBy(factor) {
    const base = fittedRadius(VIEWS[viewName]);
    userZoom = Math.min(2.2, Math.max(0.28, (goal.r * factor) / base));
    goal.r = base * userZoom;
  }
  canvas.addEventListener("pointerdown", (event) => {
    try { canvas.setPointerCapture(event.pointerId); } catch { /* not every pointer can be captured */ }
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    tap = pointers.size === 1 ? { x: event.clientX, y: event.clientY, t: performance.now(), moved: 0 } : null;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchDistance = Math.hypot(a.x - b.x, a.y - b.y);
    }
    touched();
  });
  canvas.addEventListener("pointermove", (event) => {
    const prev = pointers.get(event.pointerId);
    if (!prev) return;
    const dx = event.clientX - prev.x;
    const dy = event.clientY - prev.y;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) {
      if (tap) tap.moved += Math.abs(dx) + Math.abs(dy);
      goal.theta -= dx * 0.0062;
      goal.phi = Math.min(1.5, Math.max(0.1, goal.phi - dy * 0.005));
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDistance > 0 && distance > 0) zoomBy(pinchDistance / distance);
      pinchDistance = distance;
    }
    touched();
  });
  const release = (event) => {
    if (!pointers.has(event.pointerId)) return;
    pointers.delete(event.pointerId);
    if (tap && event.type === "pointerup" && tap.moved < 9 && performance.now() - tap.t < 600) pickAt(event.clientX, event.clientY);
    tap = null;
    pinchDistance = 0;
  };
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);
  canvas.addEventListener("wheel", (event) => {
    event.preventDefault();
    zoomBy(Math.exp(event.deltaY * 0.0012));
    touched();
  }, { passive: false });
  canvas.addEventListener("keydown", (event) => {
    const step = { ArrowLeft: [0.22, 0], ArrowRight: [-0.22, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] }[event.key];
    if (step) {
      goal.theta += step[0];
      goal.phi = Math.min(1.5, Math.max(0.1, goal.phi + step[1]));
    } else if (event.key === "+" || event.key === "=") zoomBy(0.86);
    else if (event.key === "-" || event.key === "_") zoomBy(1.16);
    else if (event.key === "Escape") select(null, true);
    else return;
    event.preventDefault();
    touched();
  });

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function pickAt(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -(((clientY - rect.top) / rect.height) * 2 - 1));
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(pickables, false);
    select(hits.length ? hits[0].object.userData.group.userData.item : null, true);
  }
  let selected = null;
  function select(item, notify) {
    selected = item || null;
    selectionRing.visible = Boolean(selected);
    if (selected) {
      const scale = { chamber: 1.75, front_gate: 3.1, core: 2.4, host: 1.2, repository: 0.8, stage: 0.85 }[selected.kind] || 1;
      selectionRing.scale.setScalar(scale);
      selectionRing.position.set(selected.x || 0, 0.09, selected.z || 0);
    }
    for (const lab of labels) lab.el.classList.toggle("sel", Boolean(selected) && lab.item === selected);
    if (notify) onPick(selected);
  }

  /* ---- real work shown in the scene ---- */
  let scan = null;
  function setScan(progress) {
    scan = progress === null || progress === undefined ? null : Math.min(1, Math.max(0, progress));
    if (!scanLine) return;
    scanLine.visible = scan !== null;
    matScanField.opacity = scan !== null ? 0.14 : 0.05;
    if (scan !== null) scanLine.position.y = 0.1 + 4.1 * scan;
  }

  let journey = null;
  function resetJourney() {
    journey = null;
    bead.visible = false;
    for (const g of ghosts) g.visible = false;
    pads.forEach((_, i) => setPad(i, "idle"));
  }
  function playJourney(stages, { instant = false } = {}) {
    resetJourney();
    const byId = new Map((Array.isArray(stages) ? stages : []).map((s) => [s.id, s.state]));
    const states = pads.map((pad) => byId.get(pad.item.id) || "none");
    labelSets.stage = true;
    if (instant || reducedMotion) {
      states.forEach((state, i) => { setPad(i, state); onStage(i, pads[i].item.id, state); });
      return;
    }
    journey = { states, t: 0, start: performance.now(), reached: -1, failed: false };
    beadMaterial.color.setHex(0xffffff);
    beadHalo.material.color.setHex(0xffffff);
    bead.visible = true;
  }

  /* ---- labels: real buttons pinned to 3D positions, thinned where they would collide ---- */
  const projected = new THREE.Vector3();
  function updateLabels() {
    const placed = [];
    for (const lab of labels) {
      let show = Boolean(labelSets[lab.cls]) || (selected !== null && lab.item === selected);
      let x = 0;
      let y = 0;
      if (show) {
        projected.copy(lab.anchor).project(camera);
        if (projected.z > 1 || projected.z < -1) show = false;
        else {
          if (!lab.w) {
            lab.w = lab.el.offsetWidth || 64;
            lab.h = lab.el.offsetHeight || 20;
          }
          x = (projected.x * 0.5 + 0.5) * size.w;
          y = (-projected.y * 0.5 + 0.5) * size.h;
          /* A label whose anchor is on screen is nudged inward rather than dropped at the edge. */
          const minX = inset.left + 4 + lab.w / 2;
          const maxX = size.w - inset.right - 4 - lab.w / 2;
          if (x > inset.left && x < size.w - inset.right && maxX > minX) x = Math.min(maxX, Math.max(minX, x));
          const l = x - lab.w / 2;
          const r = x + lab.w / 2;
          const t = y - lab.h;
          if (l < inset.left + 4 || r > size.w - inset.right - 4 || t < inset.top + 4 || y > size.h - inset.bottom - 4) show = false;
          else if (placed.some((p) => l < p[2] && r > p[0] && t < p[3] && y > p[1])) show = false;
          else placed.push([l - 5, t - 3, r + 5, y + 3]);
        }
      }
      if (show) lab.el.style.transform = `translate3d(${Math.round(x - lab.w / 2)}px,${Math.round(y - lab.h)}px,0)`;
      if (show !== lab.shown) {
        lab.shown = show;
        lab.el.classList.toggle("on", show);
      }
    }
  }
  labels.sort((a, b) => a.priority - b.priority);

  /* ---- frame ---- */
  let last = performance.now();
  const beadPoint = new THREE.Vector3();
  function frame(now) {
    if (document.hidden) return;
    resize();
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    const ease = reducedMotion ? 1 : 1 - Math.exp(-dt * 5.5);

    if (!reducedMotion && VIEWS[viewName].auto && pointers.size === 0 && now - lastInteraction > 5000 && !journey) {
      goal.theta += dt * 0.05;
    }
    cam.theta += (goal.theta - cam.theta) * ease;
    cam.phi += (goal.phi - cam.phi) * ease;
    cam.r += (goal.r - cam.r) * ease;
    cam.target.lerp(goal.target, ease);
    for (const side of ["top", "right", "bottom", "left"]) inset[side] += (insetGoal[side] - inset[side]) * ease;
    camera.setViewOffset(size.w, size.h, (inset.right - inset.left) / 2, (inset.bottom - inset.top) / 2, size.w, size.h);
    const sinPhi = Math.sin(cam.phi);
    camera.position.set(
      cam.target.x + cam.r * sinPhi * Math.sin(cam.theta),
      cam.target.y + cam.r * Math.cos(cam.phi),
      cam.target.z + cam.r * sinPhi * Math.cos(cam.theta)
    );
    camera.lookAt(cam.target);
    scene.fog.density = 0.4 / Math.max(8, cam.r);

    if (!reducedMotion) {
      core.rotation.y += dt * 0.22;
      core.rotation.x += dt * 0.07;
      cage.rotation.y -= dt * 0.09;
    }
    if (selectionRing.visible && !reducedMotion) selectionRing.material.opacity = 0.6 + 0.35 * Math.sin(now * 0.005);

    if (journey) {
      journey.t = (now - journey.start) / (JOURNEY_SECONDS * 1000);
      while (journey.reached + 1 < pads.length && padAt[journey.reached + 1] <= journey.t) {
        journey.reached += 1;
        const state = journey.states[journey.reached];
        setPad(journey.reached, state);
        onStage(journey.reached, pads[journey.reached].item.id, state);
        if (state === "failed" && !journey.failed) {
          journey.failed = true;
          beadMaterial.color.setHex(COLOR.failed);
          beadHalo.material.color.setHex(COLOR.failed);
        }
      }
      pathPoint(journey.t, beadPoint);
      bead.position.copy(beadPoint);
      for (const g of ghosts) {
        g.visible = journey.t > g.userData.lag;
        pathPoint(journey.t - g.userData.lag, g.position);
      }
      if (journey.t >= 1.02) {
        bead.visible = false;
        for (const g of ghosts) g.visible = false;
        journey = null;
      }
    }

    renderer.render(scene, camera);
    updateLabels();
  }
  resize();
  focus("overview", { immediate: true });
  renderer.setAnimationLoop(frame);
  canvas.addEventListener("webglcontextlost", (event) => event.preventDefault());

  return {
    plan,
    focus,
    setInsets,
    setMode: applyMode,
    setScan,
    playJourney,
    resetJourney,
    select: (item) => select(item, false),
    find: (kind, id) => {
      let found = null;
      units.traverse((o) => { if (o.userData && o.userData.unit && o.userData.kind === kind && o.userData.id === id) found = o.userData.item; });
      return found;
    },
    /* Counted from the scene graph as it stands, not from any constant. */
    census() {
      const counts = {};
      scene.traverse((o) => {
        if (o.userData && o.userData.unit) counts[o.userData.kind] = (counts[o.userData.kind] || 0) + 1;
      });
      return counts;
    },
    /* Read back from the live materials, so a check can see what is really drawn. */
    appearance() {
      return {
        mode,
        wireframe: matBody.wireframe,
        coreSolid: core.visible && !matCore.wireframe,
        coreGlow: matCore.emissiveIntensity,
        beams: beams.filter((beam) => beam.visible).length,
        capGlow: matCap.emissiveIntensity,
        halo: halo.material.opacity,
        pads: pads.map((pad) => pad.state),
        view: viewName
      };
    },
    dispose() {
      renderer.setAnimationLoop(null);
      renderer.dispose();
    }
  };
}
