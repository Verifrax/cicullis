/*
 * Where everything stands. Pure function of the projection manifest:
 * no drawing, no constants for counts. The 3D scene and the plan view
 * both use this, so they cannot disagree about what exists.
 *
 * Angle 0 faces the visitor (+Z). The front gate stands there.
 */

const TAU = Math.PI * 2;

export const RADII = Object.freeze({ track: 4.6, chambers: 8.6, hosts: 12.8, repositories: 17.5 });

const at = (radius, angle) => ({ x: Math.sin(angle) * radius, z: Math.cos(angle) * radius, angle });
const ordered = (list, field) => [...(Array.isArray(list) ? list : [])]
  .map((item, index) => ({ item, order: Number.isFinite(item[field]) ? item[field] : index }))
  .sort((a, b) => a.order - b.order)
  .map((entry) => entry.item);

export function layout(manifest) {
  const chambers = ordered(manifest.chambers, "position").map((c, i, all) => ({
    kind: "chamber", id: c.id, name: c.name, role: c.role, question: c.question, url: c.url,
    status: c.truth_status, ...at(RADII.chambers, Math.PI + (TAU * i) / all.length)
  }));

  const repos = ordered(manifest.repositories, "perimeter_position");
  const gateSlot = Math.max(0, repos.findIndex((r) => r.visual_class === "front_gate"));
  const repositories = repos.map((r, i, all) => {
    const front = r.visual_class === "front_gate";
    return {
      kind: front ? "front_gate" : "repository", id: r.id, name: r.name, role: r.class, url: r.url,
      license: r.license, ...at(RADII.repositories, (TAU * ((i - gateSlot + all.length) % all.length)) / all.length)
    };
  });

  const hosts = ordered(manifest.hosts, "position").map((h, i, all) => ({
    kind: "host", id: h.id, name: h.host, role: h.role, url: h.url, owner: h.owner_repo,
    mustNotBe: h.must_not_be || [], ...at(RADII.hosts, (TAU * (i + 0.5)) / all.length)
  }));

  const stages = ordered(manifest.journey, "position").map((s, i, all) => ({
    kind: "stage", id: s.id, name: s.label, role: s.role, mapsTo: s.maps_to,
    ...at(RADII.track, (TAU * i) / all.length)
  }));

  const byName = new Map();
  for (const node of repositories) byName.set(node.name, node);
  for (const node of chambers) byName.set(node.name, node);
  const rails = (Array.isArray(manifest.rails) ? manifest.rails : [])
    .map((r) => ({ kind: "rail", from: byName.get(r.from), to: byName.get(r.to), relation: r.relation }))
    .filter((r) => r.from && r.to);

  return {
    chambers, repositories, hosts, stages, rails,
    gate: repositories.find((r) => r.kind === "front_gate") || null,
    core: { kind: "core", id: "core", name: "CORE", x: 0, z: 0, angle: 0 }
  };
}

/* What the manifest itself says should exist. The checks compare the scene against this. */
export function expectedCensus(manifest) {
  const repos = Array.isArray(manifest.repositories) ? manifest.repositories : [];
  const gates = repos.filter((r) => r.visual_class === "front_gate").length;
  const names = new Set([...repos.map((r) => r.name), ...(manifest.chambers || []).map((c) => c.name)]);
  return {
    chamber: (manifest.chambers || []).length,
    repository: repos.length - gates,
    front_gate: gates,
    host: (manifest.hosts || []).length,
    stage: (manifest.journey || []).length,
    rail: (manifest.rails || []).filter((r) => names.has(r.from) && names.has(r.to)).length,
    core: 1
  };
}
