import { readFileSync, writeFileSync } from "node:fs";
import { levels, study } from "../src/levels.ts";
import {
  analyzeRoutes,
  warnOnRouteFamilies,
} from "./campaign-route-warning.mjs";

const first = "TP-0985",
  last = "TP-1000";
const audited = levels
  .filter((level) => level.id <= last)
  .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
const incoming = audited.filter((level) => level.id >= first);
if (audited.length !== 1000 || incoming.length !== 16)
  throw Error(
    "Expected fixed TP-0001–1000, with the 16 authored candidates at the end",
  );
// Deliberately separate from ordinary build, tests, and the release acceptance gate.
const signatures = audited.map((level) => analyzeRoutes(level));
const result = {
  schema: 1,
  method:
    "Winning simple fleet itinerary tuples (first arrival, no loops); normalize ports and hulls, keep handoff roles, ignore waiting and unused ports. Same signature is advisory, not proof of an identical timed challenge.",
  comparedBeforeBatch: audited.length - incoming.length,
  warnings: warnOnRouteFamilies(signatures, first),
  contracts: signatures
    .filter(({ profile }) => profile.id >= first && profile.id <= last)
    .map(({ profile, signature }) => ({
      id: profile.id,
      routeSignature: signature,
      editorialWhy: study.get(profile.id).objective,
      routeFamilies: profile.routeFamilies,
      winningSchedules: profile.schedules,
      minTotalIdle: profile.minTotalIdleBeforeDelivery,
      earliestFinish: profile.fastestFinish,
      latestFinish: profile.slowestFinish,
      timingRejectedTransfers: profile.handoffRejected,
      timingRejectedConflicts: profile.collisionRejected,
      examined: profile.examined,
    })),
};
const output = JSON.stringify(result, null, 2) + "\n";
const url = new URL("../qa/campaign-1000-curation.json", import.meta.url);
const args = process.argv.slice(2);
if (args.length === 1 && args[0] === "--write") writeFileSync(url, output);
else if (args.length) throw Error("Expected no options or --write");
else if (readFileSync(url, "utf8") !== output)
  throw Error("stale curation report");
for (const match of result.warnings)
  console.warn(
    "EDITORIAL WARNING",
    match.id,
    "matches winning paths of",
    match.sameAs.join(", "),
  );
console.log(
  `${incoming.length} candidates against ${result.comparedBeforeBatch} earlier; ${result.warnings.length} curation warnings`,
);
