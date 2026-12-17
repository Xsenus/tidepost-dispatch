import { levels, study } from "../src/levels.ts";
import { simulate, normalize, validate } from "../src/core.ts";
import { solve } from "../src/solver.ts";
import { createHash } from "node:crypto";
import { writeFileSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const sha = (s) => createHash("sha256").update(s).digest("hex");
// Remove presentation and canonicalize port/boat permutations and lane orientation.
// Upper bound is explicit; switch to partition refinement before admitting larger graphs.
function* perms(a) {
  if (!a.length) {
    yield [];
    return;
  }
  for (let i = 0; i < a.length; i++)
    for (const r of perms([...a.slice(0, i), ...a.slice(i + 1)]))
      yield [a[i], ...r];
}
// A departure at a visible tick can start a long crossing even if it will miss the
// deadline. Include the entire crossing window: the engine may report "phase"
// or show a hull in transit in that case. Ignore only phases no command can read.
function departureMask(level, lane) {
  const phases = new Set(lane.phases);
  return Array.from({ length: level.horizon }, (_, start) =>
    Array.from(
      { length: lane.length },
      (_, delta) => (start + delta) % level.period,
    ).every((phase) => phases.has(phase))
      ? 1
      : 0,
  ).join("");
}
export function signature(l) {
  if (l.ports.length > 7 || l.boats.length > 3)
    throw Error("canonicalization budget");
  const windows = new Map(
    l.lanes.map((lane) => [lane, departureMask(l, lane)]),
  );
  let best = null;
  for (const ids of perms(l.ports.map((p) => p.id))) {
    const ix = (id) => ids.indexOf(id);
    const edges = l.lanes
      .map((e) => [
        ...[ix(e.a), ix(e.b)].sort((a, b) => a - b),
        e.length,
        windows.get(e),
      ])
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    for (const bs of perms(l.boats)) {
      const rows = bs.map((b) => [
        ix(b.start),
        ix(b.goal),
        b.due,
        b.from ? bs.findIndex((x) => x.id === b.from) : -1,
      ]);
      const code = JSON.stringify([l.horizon, edges, rows]);
      if (best === null || code < best) best = code;
    }
  }
  return sha(best);
}
export function audit(ls) {
  const ids = new Set(),
    sigs = new Set();
  return ls.map((l) => {
    validate(l);
    if (ids.has(l.id)) throw Error("duplicate ID " + l.id);
    ids.add(l.id);
    const sig = signature(l);
    if (sigs.has(sig)) throw Error("equivalent level " + l.id);
    sigs.add(sig);
    const { plan, explored } = solve(l);
    if (!plan || !normalize(l, plan)) throw Error("not proven " + l.id);
    const actual = simulate(l, plan);
    if (actual.status !== "won") throw Error("replay mismatch " + l.id);
    return {
      id: l.id,
      version: l.version,
      signature: sig,
      solverNodes: explored,
      replay: plan,
      deliveryTick: actual.frames.at(-1).tick,
    };
  });
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const rows = audit(levels).map((row) => {
    const meta = study.get(row.id);
    if (!meta || !meta.objective || !meta.family)
      throw Error("missing campaign metadata " + row.id);
    return {
      ...row,
      family: meta.family,
      tier: meta.tier,
      objective: meta.objective,
    };
  });
  const json = JSON.stringify({ schema: 2, levels: rows }, null, 2) + "\n";
  const url = new URL("../qa/catalog.json", import.meta.url);
  if (process.argv.includes("--write")) writeFileSync(url, json);
  else if (readFileSync(url, "utf8") !== json)
    throw Error("stale qa/catalog.json");
  console.log(
    rows.length + " distinct, independently solved and replayed levels",
  );
  if (process.argv.includes("--release") && rows.length < 1000) {
    console.error("Release blocked: fewer than 1000 verified levels");
    process.exitCode = 1;
  }
}
