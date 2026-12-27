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
    const number = Number(id.value.slice(3));
    const tide = period?.value ?? 4;
    if (number !== Number(node.elements[0].elements[0].value.slice(3)) + rows.length ||
        version.value < 1 || version.value > 3 || tide < 3 || tide > 6 || tier.value < 1 || tier.value > 5) return;
    // Three revisions × five tiers × four periods fit in one ASCII byte.
    // Unrecognised revisions keep the original array rather than truncating.
    const header = String.fromCharCode(48 + (version.value - 1) * 20 + (tier.value - 1) * 4 + tide - 3);
    rows.push({ header, prose, map: [places.value, lanes.value, boats.value] });
  }
  return { start: node.start, end: node.end, names, rows, first: Number(node.elements[0].elements[0].value.slice(3)) };
}

// Extra voyages, radio messages and lessons live in static arrays. Only
// visit values, never object keys, function bodies or computed expressions.
// A non-eligible string (e.g. a schedule with Latin port IDs) stays as is.
function collect(node, batches, notes) {
  if (!node) return;
  const group = batch(node);
  if (group) return batches.push(group);
  if (node.type === "Literal" && typeof node.value === "string" &&
      node.value.length >= 12 && /[А-Яа-яЁё]/.test(node.value) && !/[a-zA-Z~]/.test(node.value)) {
    notes.push(node);
  } else if (node.type === "ObjectExpression") {
    for (const field of node.properties) collect(field.value, batches, notes);
  } else if (node.type === "ArrayExpression" || node.type === "CallExpression") {
    for (const item of node.elements ?? node.arguments) collect(item, batches, notes);
  }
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
  const batches = [], notes = [], counts = new Map();
  for (const statement of tree.body) {
    const decl = statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;
    if (decl?.type === "VariableDeclaration") for (const {init} of decl.declarations)
      if (init?.type === "ArrayExpression" || init?.type === "ObjectExpression") collect(init, batches, notes);
  }
  if (!batches.length) return;
  const word = /[А-Яа-яЁё]+/g;
  function count(text) {
    for (const w of text.match(word) ?? []) counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  for (const { rows } of batches) for (const { prose } of rows) count(prose);
  for (const note of notes) count(note.value);
  const list = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a));
  const tokens = new Map(list.map((w, i) => [w, token(i)]));
  const encode = text => text.replace(word, w => tokens.get(w)).replace(/(?<=[A-Za-z]) (?=[A-Z])/g, "");
  const extras = notes.map(note => encode(note.value)).join("~");
  const edits = notes.map(({start, end}, i) => ({start, end, text: "__postalNotes[" + i + "]"}));
  for (const { start, end, names, rows, first } of batches) {
    const packed = rows.map(({header, map, prose}) =>
      header + [...map, encode(prose)].join("|")).join("\n");
    edits.push({start, end, text: "__postal(" + names + "," + first + "," + JSON.stringify(packed) + ")"});
  }
  const parts = [];
  let cursor = 0;
  for (const {start, end, text} of edits.sort((a,b) => a.start - b.start)) {
    parts.push(code.slice(cursor, start), text);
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
    function __expand(text) {
      return text.replace(/[A-Z][a-z]*/g, (key, pos) => {
        let n = key.charCodeAt(0) - 65;
        for (let j = 1; j < key.length; j++) n = (n + 1) * 26 + key.charCodeAt(j) - 97;
        const next = text.charCodeAt(pos + key.length);
        return __postalWords[n] + (next >= 65 && next <= 90 ? " " : "");
      }).split("~");
    }
    const __postalNotes = __expand(${JSON.stringify(extras)});
    function __postal(names, first, data) {
      return data.split("\\n").map((row, offset) => {
        const [ports, lanes, boats, text] = row.slice(1).split("|");
        const header = row.charCodeAt(0) - 48;
        const flags = header % 20;
        const id = "TP-" + String(first + offset).padStart(4,"0");
        const [title, brief, hint] = __expand(text);
        return [id, 1 + Math.floor(header / 20), title, brief, hint, "", 1 + (flags >> 2), "", [names, ports], lanes, boats, 3 + (flags & 3)];
      });
    }
  `;
  return { code: decoder + parts.join(""), map: null };
}
