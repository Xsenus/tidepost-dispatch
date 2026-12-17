import { createHash } from "node:crypto";
import { profile } from "./campaign-profile.mjs";

function* permutations(xs) {
  if (xs.length === 0) yield [];
  else
    for (let i = 0; i < xs.length; i++)
      for (const tail of permutations(xs.slice(0, i).concat(xs.slice(i + 1))))
        yield [xs[i], ...tail];
}

/**
 * Editorial signal only. Compare the entire set of winning simple itinerary
 * tuples, even when route timing or names differ. Unused ports are ignored,
 * but hull start/destination and directed dependencies are preserved.
 */
export function analyzeRoutes(level, budget = 100_000) {
  if (level.ports.length > 7 || level.boats.length > 3)
    throw Error("route warning canonicalization budget " + level.id);
  let families;
  const stats = profile(level, budget, (all) => {
    families = all;
  });
  const byId = new Map(level.boats.map((boat) => [boat.id, boat]));
  const used = new Set(
    families.flatMap((tuple) => tuple.flatMap(([, path]) => path)),
  );
  const indexed = families.map((tuple) => new Map(tuple));
  let canonical;
  for (const order of permutations([...byId.keys()])) {
    // Hull roles fix their start/finish labels. Only non-terminal ports can
    // still be permuted under a given hull order.
    const startFinish = [
      ...new Set(
        order.flatMap((id) => {
          const b = byId.get(id);
          return [b.start, b.goal];
        }),
      ),
    ];
    const intermediate = [...used].filter((id) => !startFinish.includes(id));
    for (const transit of permutations(intermediate)) {
      const port = new Map(
        [...startFinish, ...transit].map((id, i) => [id, i]),
      );
      const roles = order.map((id) => {
        const b = byId.get(id);
        return [port.get(b.start), port.get(b.goal), order.indexOf(b.from)];
      });
      const routes = indexed
        .map((tuple) =>
          JSON.stringify(
            order.map((id) => tuple.get(id).map((stop) => port.get(stop))),
          ),
        )
        .sort();
      const value = JSON.stringify([roles, routes]);
      if (canonical === undefined || value < canonical) canonical = value;
    }
  }
  return {
    profile: stats,
    signature: createHash("sha256").update(canonical).digest("hex"),
  };
}

export function warnOnRouteFamilies(rows, firstId) {
  const seen = new Map();
  const warnings = [];
  const ordered = [...rows].sort((a, b) =>
    a.profile.id < b.profile.id ? -1 : a.profile.id > b.profile.id ? 1 : 0,
  );
  for (const row of ordered) {
    const id = row.profile.id;
    const earlier = seen.get(row.signature) ?? [];
    if (id >= firstId && earlier.length)
      warnings.push({ id, sameAs: [...earlier] });
    earlier.push(id);
    seen.set(row.signature, earlier);
  }
  return warnings;
}
