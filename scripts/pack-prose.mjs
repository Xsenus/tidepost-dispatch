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

// A second alphabet is available for pairs of words separated by one
// ordinary space. Never borrow a punctuation mark found in the text.
// Restrict this pass to contract prose, leaving the side notes untouched.
function packPairs(rows) {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
  const source = rows.join("");
  const marks = [..."!#%&()*+/=?@^_{}"].filter(c => !source.includes(c)).join("");
  const slots = marks.length * letters.length;
  const uses = new Map();
  const parts = rows.map(s => s.match(/[A-Z][a-z]*|[^A-Z]+/g) ?? []);
  for (const line of parts) {
    for (let i = 1; i < line.length; i++) {
      if (!/^[A-Z]/.test(line[i - 1]) || !/^[A-Z]/.test(line[i])) continue;
      const pair = line[i - 1] + line[i];
      if (pair.length <= 2) continue;
      if (!uses.has(pair)) uses.set(pair, []);
      uses.get(pair).push([line, i]);
    }
  }
  const saving = (pair, count) => (pair.length - 2) * count - pair.length - 1;
  const ranked = Array.from(uses, ([pair, hits]) => ({ pair, hits, bytes: saving(pair, hits.length) }));
  const pairs = [];
  for (const { pair, hits, bytes } of ranked.sort((a,b) => b.bytes - a.bytes)) {
    const n = pairs.length;
    if (n === slots || bytes <= 0) break;
    // Earlier substitutions can consume either word. Two copies of the
    // same pair can overlap in a sequence such as "да да да".
    const free = [];
    for (const [line, i] of hits) {
      const last = free.at(-1);
      if (last && last[0] === line && last[1] === i - 1) continue;
      if (line[i - 1] + line[i] === pair) free.push([line, i]);
    }
    if (saving(pair, free.length) <= 0) continue;
    pairs.push(pair);
    const code = marks[Math.floor(n / letters.length)] + letters[n % letters.length];
    for (const [line, i] of free) {
      line[i - 1] = code;
      line[i] = "";
    }
  }
  return { marks, letters, pairs, lines: parts.map(line => line.join("")) };
}

export function packProse(code, tree) {
  const batches = [], notes = [], counts = new Map(), dictionaries = [];
  for (const statement of tree.body) {
    const decl = statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;
    if (decl?.type === "VariableDeclaration") for (const {init} of decl.declarations) {
      // Port names and chapter titles can share the word dictionary. Encode
      // each flat list as one string instead of emitting one lookup per item.
      if (init?.type === "ArrayExpression" && init.elements.length &&
          init.elements.every(f => typeof f?.value === "string" && /^[А-Яа-яЁё ]+$/.test(f.value))) {
        dictionaries.push(init);
      } else if (init?.type === "ArrayExpression" || init?.type === "ObjectExpression") {
        collect(init, batches, notes);
      }
    }
  }
  if (!batches.length) return;
  const word = /[А-Яа-яЁё]+/g;
  function count(text) {
    for (const w of text.match(word) ?? []) counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  for (const { rows } of batches) for (const { prose } of rows) count(prose);
  for (const note of notes) count(note.value);
  for (const names of dictionaries) for (const place of names.elements) count(place.value);
  // Keep frequent words in the shortest token bands. Only sort within a
  // band, so prefix compression cannot lengthen the encoded story text.
  const byUsage = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a));
  const list = [];
  for (let i = 0, size = 26; i < byUsage.length; i += size, size *= 26)
    list.push(...byUsage.slice(i, i + size).sort());
  const tokens = new Map(list.map((w, i) => [w, token(i)]));
  const encode = text => text.replace(word, w => tokens.get(w)).replace(/(?<=[A-Za-z]) (?=[A-Z])/g, "");
  const extras = notes.map(note => encode(note.value)).join("~");
  const edits = notes.map(({start, end}, i) => ({start, end, text: "__postalNotes[" + i + "]"}));
  for (const { start, end, elements } of dictionaries) {
    const ports = elements.map(place => encode(place.value)).join("~");
    edits.push({start, end, text: "__expand(" + JSON.stringify(ports) + ")"});
  }
  const { marks, letters, pairs, lines } = packPairs(batches.flatMap(b => b.rows.map(r => encode(r.prose))));
  let index = 0;
  for (const { start, end, names, rows, first } of batches) {
    const packed = rows.map(({header, map}) =>
      header + [...map, lines[index++]].join("|")).join("\n");
    edits.push({start, end, text: "__postal(" + names + "," + first + "," + JSON.stringify(packed) + ")"});
  }
  const parts = [];
  let cursor = 0;
  for (const {start, end, text} of edits.sort((a,b) => a.start - b.start)) {
    parts.push(code.slice(cursor, start), text);
    cursor = end;
  }
  parts.push(code.slice(cursor));
  // Escape Cyrillic to 0..q. The remaining printable characters r..~
  // encode the number of initial letters copied from the previous word.
  const compact = list.map((w, i) => {
    let shared = 0;
    while (i && shared < 12 && shared < w.length && list[i - 1][shared] === w[shared]) shared++;
    const rest = Array.from(w.slice(shared), c =>
      c === "Ё" ? "p" : c === "ё" ? "q" : String.fromCharCode(c.charCodeAt(0) - 992)
    ).join("");
    return String.fromCharCode(114 + shared) + rest;
  }).join("");
  const decoder = `
    let __prior = "";
    const __postalWords = (${JSON.stringify(compact)}.replace(/[0-q]/g,
      c => String.fromCharCode(c === "p" ? 1025 : c === "q" ? 1105 : c.charCodeAt(0) + 992)
    ).match(/[r-~][^r-~]*/g) || []).map(w =>
      __prior = __prior.slice(0, w.charCodeAt(0) - 114) + w.slice(1)
    );
    function __expand(text) {
      return text.replace(/[A-Z][a-z]*/g, (key, pos) => {
        let n = key.charCodeAt(0) - 65;
        for (let j = 1; j < key.length; j++) n = (n + 1) * 26 + key.charCodeAt(j) - 97;
        const next = text.charCodeAt(pos + key.length);
        return __postalWords[n] + (next >= 65 && next <= 90 ? " " : "");
      }).split("~");
    }
    const __postalNotes = __expand(${JSON.stringify(extras)});
    const __pairs = ${JSON.stringify(pairs.join(" "))}.split(" ");
    function __postal(names, first, data) {
      return data.split("\\n").map((row, offset) => {
        const [ports, lanes, boats, text] = row.slice(1).split("|");
        const header = row.charCodeAt(0) - 48;
        const flags = header % 20;
        const id = "TP-" + String(first + offset).padStart(4,"0");
        const prose = text.replace(/[^A-Za-z][A-Za-z]/g, key => {
          const group = ${JSON.stringify(marks)}.indexOf(key[0]);
          return group < 0 ? key : __pairs[group * ${letters.length} + ${JSON.stringify(letters)}.indexOf(key[1])];
        });
        const [title, brief, hint] = __expand(prose);
        return [id, 1 + Math.floor(header / 20), title, brief, hint, "", 1 + (flags >> 2), "", [names, ports], lanes, boats, 3 + (flags & 3)];
      });
    }
  `;
  return { code: decoder + parts.join(""), map: null };
}
