// Compress only player-facing recipe text, per final chunk. The raw catalog,
// Node solver, rules and saves never pass through this code.
function collect(node, texts) {
  if (!node || typeof node !== "object") return;
  if (node.type === "ArrayExpression") {
    const row = node.elements;
    if ([11,12].includes(row.length) && /^TP-\d{4}$/.test(row[0]?.value) &&
        Number.isInteger(row[1]?.value)) {
      for (const field of row.slice(2, 5)) {
        if (typeof field?.value === "string" && !/[a-z]/i.test(field.value)) texts.push(field);
      }
      return;
    }
  }
  for (const child of Object.values(node)) collect(child, texts);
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
  const texts = [], counts = new Map();
  collect(tree, texts);
  if (!texts.length) return;
  const word = /[А-Яа-яЁё]+/g;
  for (const { value } of texts)
    for (const w of value.match(word) ?? []) counts.set(w, (counts.get(w) ?? 0) + 1);
  const list = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a));
  const tokens = new Map(list.map((w, i) => [w, token(i)]));
  const parts = [];
  let cursor = 0;
  for (const { start, end, value } of texts.sort((a,b) => a.start - b.start)) {
    const packed = value.replace(word, w => tokens.get(w)).replace(/(?<=[A-Za-z]) (?=[A-Z])/g, "");
    parts.push(code.slice(cursor, start), "__postal(" + JSON.stringify(packed) + ")");
    cursor = end;
  }
  parts.push(code.slice(cursor));
  const decoder = `
    const __postalWords = ${JSON.stringify(list.join(" "))}.split(" ");
    function __postal(text) {
      return text.replace(/[A-Z][a-z]*/g, (key, pos) => {
        let n = key.charCodeAt(0) - 65;
        for (let j = 1; j < key.length; j++) n = (n + 1) * 26 + key.charCodeAt(j) - 97;
        const next = text.charCodeAt(pos + key.length);
        return __postalWords[n] + (next >= 65 && next <= 90 ? " " : "");
      });
    }
  `;
  return { code: decoder + parts.join(""), map: null };
}
