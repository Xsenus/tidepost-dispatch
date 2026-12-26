import { cpus, platform, arch, release, totalmem } from "node:os";
import { performance } from "node:perf_hooks";
import { levels } from "../src/levels.ts";
import { validate } from "../src/core.ts";
import { solve } from "../src/solver.ts";
import { signature } from "./catalog-core.mjs";

const all = [0, 1, 2, 3];
const edge = (a, b, length = 1, phases = all) => ({ a, b, length, phases });
// Authored synthetic fixture, not a candidate campaign level. It sits exactly
// at both existing cardinality caps and combines windows, a handoff and detours.
const ceiling = {
  id: "TP-9901",
  version: 1,
  title: "Synthetic ceiling",
  brief: "",
  hint: "",
  period: 4,
  horizon: 8,
  ports: Array.from("ABCDEFG", (id, i) => ({
    id,
    name: id,
    xy: [10 + i * 12, 20 + (i % 2) * 55],
  })),
  lanes: [
    edge("A", "B"),
    edge("B", "C", 2, [1, 2]),
    edge("C", "D", 1, [3]),
    edge("B", "E", 1, [1]),
    edge("E", "D", 2, [2, 3]),
    edge("F", "E"),
    edge("D", "G"),
    edge("C", "E", 1, [1, 3]),
    edge("A", "F", 2),
    edge("E", "G", 1, [2]),
    edge("F", "G", 2, [0, 1]),
  ],
  boats: [
    { id: "A", start: "A", goal: "D", due: 4 },
    { id: "B", start: "F", goal: "G", due: 6 },
    { id: "C", start: "D", goal: "E", due: 8, from: "A" },
  ],
};
validate(ceiling);
const fact = (n) => (n < 2 ? 1 : n * fact(n - 1));
const round = (ms) => +ms.toFixed(3);
function samples(run, count) {
  run();
  run(); // Warm-up. Excluded from each series.
  const times = [];
  let result;
  for (let i = 0; i < count; i++) {
    const start = performance.now();
    result = run();
    times.push(performance.now() - start);
  }
  const sorted = [...times].sort((a, b) => a - b);
  return {
    result,
    milliseconds: {
      min: round(sorted[0]),
      median: round(sorted[(sorted.length - 1) / 2]),
      max: round(sorted.at(-1)),
      samples: times.map(round),
    },
  };
}
function profile(catalog, count) {
  const canon = samples(() => catalog.map(signature), count);
  const solver = samples(() => catalog.map((l) => solve(l)), count);
  if (
    canon.result.length !== catalog.length ||
    solver.result.some((r) => !r.plan)
  )
    throw Error("benchmark fixture invalid");
  return {
    levels: catalog.length,
    ports: Math.max(...catalog.map((l) => l.ports.length)),
    lanes: Math.max(...catalog.map((l) => l.lanes.length)),
    boats: Math.max(...catalog.map((l) => l.boats.length)),
    serializationOrdersPerPass: catalog
      .map((l) => fact(l.ports.length) * fact(l.boats.length))
      .reduce((a, b) => a + b, 0),
    solverNodesPerPass: solver.result.reduce((sum, r) => sum + r.explored, 0),
    signatureMilliseconds: canon.milliseconds,
    solveMilliseconds: solver.milliseconds,
  };
}
const count = 9;
console.log(
  JSON.stringify(
    {
      environment: {
        platform: platform(),
        platformRelease: release(),
        architecture: arch(),
        node: process.version,
        cpuModel: cpus()[0]?.model ?? "unknown",
        logicalProcessors: cpus().length,
        systemMemoryGiB: +(totalmem() / 2 ** 30).toFixed(1),
      },
      scope:
        "single process, warm, sequential, signature and solve measured separately; no migration, UI, I/O, replay or CI",
      warmupPerSeries: 2,
      sampleCountPerSeries: count,
      campaign: profile(levels, count),
      representativeCeiling: profile([ceiling], count),
    },
    null,
    2,
  ),
);
