import { readFileSync, writeFileSync } from "node:fs";
import { levels } from "../src/levels.ts";
import { profile } from "./campaign-profile.mjs";

const batch = levels.filter(
  (l) => Number(l.id.slice(3)) >= 97 && Number(l.id.slice(3)) <= 120,
);
if (batch.length !== 24)
  throw Error("Expected 24 authored contracts between TP-0097 and TP-0120");
const doc = {
  schema: 1,
  method:
    "simple route assignments only, commands end at first arrival; capacity, phase windows, dependency modeled separately; not a player timing estimate",
  levels: batch.map((l) => profile(l)),
};
const output = JSON.stringify(doc, null, 2) + "\n";
const url = new URL("../qa/campaign-120-profile.json", import.meta.url);
const flags = process.argv.slice(2);
if (flags.some((x) => x !== "--write") || flags.length > 1)
  throw Error("Expected no options or --write");
if (flags.includes("--write")) writeFileSync(url, output);
else if (readFileSync(url, "utf8") !== output)
  throw Error("stale campaign profile");
const mixed = doc.levels.filter((l) => l.routeFamilies > 1).length;
console.log(
  `${batch.length} bounded profiles; ${mixed} contracts have at least 2 distinct route assignments`,
);
