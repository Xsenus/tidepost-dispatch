// The authored recipes also include prose for the solver audit. Keep those
// fields in Node and the manifest, but omit them from the offline game.
function playableRecipes() {
  return {
    name: "tidepost-playable-recipes",
    apply: "build",
    enforce: "post", // parse the JS after Vite strips the TypeScript types
    transform(code, id) {
      if (!/\/src\/campaign(?:-[a-z-]+)?\.ts$/.test(id) || !code.includes("TP-")) return;
      const edits = [];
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
          }
        }
      }
      if (!edits.length) return;
      for (const { start, end } of edits.reverse()) code = code.slice(0, start) + '""' + code.slice(end);
      return { code, map: null };
    },
  };
}

export default { base: './', plugins: [playableRecipes()] };
