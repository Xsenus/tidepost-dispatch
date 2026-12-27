import { coordinates, digits, passageCode } from "./src/packing.ts";
import { packProse } from "./scripts/pack-prose.mjs";

// The runtime decoder lives in src/campaign.ts. Build a separate dictionary
// per file, in declaration order, so parallel module transforms stay deterministic.
function packPorts(list, names) {
  return list.split(" ").map(spec => {
    const match = /^([A-Z]):(\d{1,2}),(\d{1,2}):([^:]+)$/.exec(spec);
    if (!match) throw Error("Bad campaign port " + spec);
    const [, id, x, y, name] = match;
    if (!names.includes(name)) names.push(name);
    const index = names.indexOf(name);
    return id + coordinates(+x, +y, index);
  }).join("");
}

// Fixed-width hull records keep the original boat order, including a
// recipient that precedes its sender. A single base-36 digit covers all dues.
function packBoats(list, ref) {
  return list.split(" ").map(spec => {
    const match = /^([A-C]):([A-Z])>([A-Z]):(\d{1,2})(?:\/([A-C]))?$/.exec(spec);
    if (!match || +match[4] > 12 || +match[4] < 1) throw Error("Bad campaign boat " + spec);
    const [, id, start, goal, due, from] = match;
    return digits["ABC".indexOf(id) * 8 + ref(start)] +
      digits["-ABC".indexOf(from ?? "-") * 8 + ref(goal)] + (+due).toString(36);
  }).join("");
}

function packLanes(list, ref, period = 4) {
  return list.split(" ").map(spec => {
    const match = /^([A-Z])-([A-Z]):([1-3])(?:@([0-5]+))?$/.exec(spec);
    if (!match) throw Error("Bad campaign lane " + spec);
    const [, a, b, length, phases] = match;
    let mask = 0;
    for (const phase of phases ?? "012345".slice(0, period)) {
      const bit = 1 << Number(phase);
      if (Number(phase) >= period || (mask & bit)) throw Error("Bad campaign phase " + spec);
      mask |= bit;
    }
    return digits[ref(a) * 8 + ref(b)] + passageCode(+length, mask, period);
  }).join("");
}

// The authored recipes also include prose for the solver audit. Keep those
// fields in Node and the manifest, but omit them from the offline game.
function playableRecipes() {
  return {
    name: "tidepost-playable-recipes",
    apply: "build",
    enforce: "post", // parse the JS after Vite strips the TypeScript types
    renderChunk(code) {
      if (code.includes("TP-")) return packProse(code, this.parse(code));
    },
    transform(code, id) {
      if (!/\/src\/campaign(?:-[a-z-]+)?\.ts$/.test(id) || !code.includes("TP-")) return;
      const edits = [];
      const names = [];
      for (const node of this.parse(code).body) {
        if (node.type !== "VariableDeclaration") continue;
        for (const { id, init } of node.declarations) {
          if (!["recipes", "batch"].includes(id.name) || init?.type !== "ArrayExpression") continue;
          for (const row of init.elements) {
            const fields = row?.elements;
            if (!fields || !/^TP-\d{4}$/.test(fields[0]?.value) || ![11, 12].includes(fields.length))
              this.error("Unknown Tidepost recipe layout");
            // Only family and QA objective. The player sees the difficulty,
            // brief and original hint, and all rules are kept byte for byte.
            for (const column of [5, 7]) {
              const field = fields[column];
              if (typeof field?.value !== "string") this.error("Expected study text");
              edits.push(field);
            }
            const ports = packPorts(fields[8].value, names);
            // Fall back to the original recipe if a future batch outgrows
            // the one-character dictionary index.
            if (names.length > 36 || ports.length > 8 * 4) continue;
            const ids = fields[8].value.split(" ").map(spec => spec[0]);
            const ref = id => {
              if (!ids.includes(id)) throw Error("Unknown port " + id);
              return ids.indexOf(id);
            };
            const lanes = packLanes(fields[9].value, ref, fields[11]?.value);
            edits.push({
              start: fields[8].start,
              end: fields[10].end,
              text: `[portNames,"${ports}"],"${lanes}","${packBoats(fields[10].value, ref)}"`,
            });
          }
        }
      }
      if (!edits.length) return;
      for (const { start, end, text = '""' } of edits.reverse())
        code = code.slice(0, start) + text + code.slice(end);
      code = `const portNames = ${JSON.stringify(names)};\n` + code;
      return { code, map: null };
    },
  };
}

// Discard indentation between complete SVG elements before template
// literals become JS strings. Preserve labels, path data and CSS spacing.
function compactCharts() {
  return {
    name: "tidepost-chart-whitespace",
    apply: "build",
    enforce: "pre",
    transform(code, id) {
      if (!/\/src\/chart(?:-[a-z-]+)?\.ts$/.test(id)) return;
      const compact = code.replace(/>\r?\n[ \t]+(?=<[a-zA-Z/])/g, ">");
      if (compact !== code) return { code: compact, map: null };
    },
  };
}

export default { base: './', plugins: [compactCharts(), playableRecipes()] };
