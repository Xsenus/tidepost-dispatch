import { readFileSync, writeFileSync } from "node:fs";
import { levels } from "../src/levels.ts";
import { renderGoals } from "./goals-core.mjs";

const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== "--write"))
  throw Error("Expected --write or no arguments");
const file = new URL("../src/goals-data.ts", import.meta.url);
const data = renderGoals(levels);
if (args.length) writeFileSync(file, data);
else if (readFileSync(file, "utf8").replaceAll("\r\n", "\n") !== data)
  throw Error("Stale goals. Run node --experimental-strip-types scripts/goals.mjs --write");
console.log("Verified goals for " + levels.length + " contracts");
