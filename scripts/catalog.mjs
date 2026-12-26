// This file is the executable, not an importable helper. Enter the checks
// unconditionally: argv's entry path need not equal Node's real module URL.
import { levels, study } from "../src/levels.ts";
import { audit } from "./catalog-core.mjs";
import { writeFileSync, readFileSync } from "node:fs";

const args = process.argv.slice(2);
const write = args.includes("--write"),
  release = args.includes("--release");
if (
  args.some((arg) => arg !== "--write" && arg !== "--release") ||
  (write && release)
)
  throw Error("Expected either --write or --release, not both");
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
if (write) writeFileSync(url, json);
else if (readFileSync(url, "utf8") !== json)
  throw Error("stale qa/catalog.json");
console.log(
  rows.length + " distinct, independently solved and replayed levels",
);
if (release && rows.length < 1000) {
  console.error("Release blocked: fewer than 1000 verified levels");
  process.exitCode = 1;
}
