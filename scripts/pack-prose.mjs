// Collect the arrays emitted by the recipe transform, after Rollup has linked
// their name dictionaries. Ignore unrecognised layouts and leave them intact.
function batch(node) {
  if (node.type !== "ArrayExpression" || !node.elements.length) return;
  const rows = [];
  let names;
  for (const item of node.elements) {
    const row = item?.elements;
    if (!row || ![11, 12].includes(row.length) || !/^TP-\d{4}$/.test(row[0]?.value)) return;
    const [id, version, title, brief, hint, family, tier, objective, ports, lanes, boats, period] = row;
    const [dictionary, places] = ports?.elements ?? [];
    if (dictionary?.type !== "Identifier" || (names && names !== dictionary.name) ||
        family?.value !== "" || objective?.value !== "" || !Number.isInteger(version?.value) ||
        !Number.isInteger(tier?.value) || (row.length === 12 && !Number.isInteger(period?.value))) return;
    names = dictionary.name;
    const prose = [title.value, brief.value, hint.value].join("~");
    if (![title, brief, hint, places, lanes, boats].every(field =>
      typeof field?.value === "string" && !/[~|\n]/.test(field.value)) || /[a-z]/i.test(prose)) return;
    const header = [id.value.slice(3), version.value, tier.value, period?.value ?? 4];
    rows.push({ header, prose, map: [places.value, lanes.value, boats.value] });
  }
  return { start: node.start, end: node.end, names, rows };
}

function collect(node, batches) {
  if (!node || typeof node !== "object") return;
  const group = batch(node);
  if (group) batches.push(group);
  else for (const child of Object.values(node)) collect(child, batches);
}

// Bijective base 26. A capital starts a word, so consecutive codes need no
// separators. Keep punctuation, numbers, line breaks and double spaces intact.
function token(index) {
  let tail = "";
  while (index >= 26) {
    tail = String.fromCharCode(97 + index % 26) + tail;
    index = Math.floor(index / 26) - 1;
  }
  return String.fromCharCode(65 + index) + tail;
}

export function packProse(code, tree) {
  const batches = [], counts = new Map();
  collect(tree, batches);
  if (!batches.length) return;
  const word = /[А-Яа-яЁё]+/g;
  for (const { rows } of batches) for (const { prose } of rows)
    for (const w of prose.match(word) ?? []) counts.set(w, (counts.get(w) ?? 0) + 1);
  const list = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a));
  const tokens = new Map(list.map((w, i) => [w, token(i)]));
  const parts = [];
  let cursor = 0;
  // One literal per batch, one dictionary expansion per contract. No embedded
  // JS expressions in the string. In particular, port IDs never enter replace().
  for (const { start, end, names, rows } of batches.sort((a,b) => a.start - b.start)) {
    const packed = rows.map(({header, map, prose}) => [
      ...header, ...map, prose.replace(word, w => tokens.get(w)).replace(/(?<=[A-Za-z]) (?=[A-Z])/g, ""),
    ].join("|")).join("\n");
    parts.push(code.slice(cursor, start), "__postal(" + names + "," + JSON.stringify(packed) + ")");
    cursor = end;
  }
  parts.push(code.slice(cursor));
  // This dictionary contains only Russian words separated by spaces. Store
  // U+0410..U+044F as single-byte 0..o and use p/q for the two forms of ё.
  // JSON.stringify quotes backslashes. Other text and port IDs stay verbatim.
  const compact = list.join(" ").replace(word, w => Array.from(w, c =>
    c === "Ё" ? "p" : c === "ё" ? "q" : String.fromCharCode(c.charCodeAt(0) - 992),
  ).join(""));
  const decoder = `
    const __postalWords = ${JSON.stringify(compact)}.replace(/[0-q]/g,
      c => String.fromCharCode(c === "p" ? 1025 : c === "q" ? 1105 : c.charCodeAt(0) + 992)
    ).split(" ");
    function __postal(names, data) {
      return data.split("\\n").map(row => {
        const [number, version, tier, period, ports, lanes, boats, text] = row.split("|");
        const [title, brief, hint] = text.replace(/[A-Z][a-z]*/g, (key, pos) => {
          let n = key.charCodeAt(0) - 65;
          for (let j = 1; j < key.length; j++) n = (n + 1) * 26 + key.charCodeAt(j) - 97;
          const next = text.charCodeAt(pos + key.length);
          return __postalWords[n] + (next >= 65 && next <= 90 ? " " : "");
        }).split("~");
        return ["TP-" + number, +version, title, brief, hint, "", +tier, "", [names, ports], lanes, boats, +period];
      });
    }
  `;
  return { code: decoder + parts.join(""), map: null };
}
