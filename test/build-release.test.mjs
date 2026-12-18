import assert from "node:assert/strict";
import test from "node:test";
import { basename, dirname, join, resolve, sep } from "node:path";
import { buildRelease, catalogInfo, localIO } from "../scripts/build-release.mjs";

const fixture = (count) => Buffer.from(JSON.stringify({
  schema: 2,
  levels: Array.from({ length: count }, (_, i) => ({
    id: "TP-" + String(i + 1).padStart(4, "0"),
    version: 1, signature: (i + 1).toString(16).padStart(64, "0"),
  })),
}));
function model(count, fail, drift) {
  const calls = [], state = { destination: false, ready: false };
  let reads = 0;
  const io = {};
  for (const name of ["clear", "acquire", "audit", "begin", "build", "finish", "promote", "discard", "release", "snapshot"])
    io[name] = (...args) => {
      calls.push([name, ...args]);
      if (name === fail) {
        if (name === "promote") state.destination = true; // exclusive mkdir occurred
        throw Error(fail);
      }
      if (name === "snapshot") return {
        ...catalogInfo(fixture(count)), commit: ++reads === drift ? "new" : "old",
      };
      if (name === "begin") return "our-stage";
      if (name === "promote") {
        state.destination = true;
        args[1](); // final committed-source read before READY
        state.ready = true;
      }
    };
  return { io, calls, state, steps: () => calls.map((x) => x[0]) };
}

test("999 cannot begin a staging directory, build, or publish", () => {
  const m = model(999);
  assert.throws(() => buildRelease(m.io), /999\/1000/);
  assert.deepEqual(m.steps(), ["clear", "snapshot"]);
  assert.equal(m.state.destination, false);
});
test("synthetic 1000 does not bypass solver audit; only its injected success can reach the move", () => {
  const red = model(1000, "audit");
  assert.throws(() => buildRelease(red.io), /audit/);
  assert.ok(!red.steps().includes("begin") && !red.steps().includes("build"));
  const m = model(1000);
  buildRelease(m.io);
  assert.deepEqual(m.steps(), [
    "clear", "snapshot", "acquire", "clear", "snapshot", "audit", "snapshot",
    "begin", "build", "snapshot", "finish", "snapshot", "clear", "promote",
    "snapshot", "discard", "release",
  ]);
  assert.equal(m.state.ready, true);
});
test("stale output, dirty worktree, or another build stop without cleanup", () => {
  for (const fail of ["clear", "snapshot", "acquire"]) {
    const m = model(1000, fail);
    assert.throws(() => buildRelease(m.io), new RegExp(fail));
    assert.ok(!m.steps().some((x) => ["audit", "build", "discard", "release"].includes(x)));
  }
});
test("drift and failures never mark a candidate ready; partial promotion stays unmarked", () => {
  for (const [fail, drift] of [["build"], ["finish"], ["promote"], [undefined, 4], [undefined, 5], [undefined, 6]]) {
    const m = model(1000, fail, drift);
    assert.throws(() => buildRelease(m.io));
    assert.deepEqual(m.calls.at(-2), ["discard", "our-stage"]);
    assert.equal(m.state.ready, false);
    assert.equal(m.state.destination, fail === "promote" || drift === 6);
  }
});
test("schema and duplicate IDs/signatures cannot count toward the threshold", () => {
  const raw = JSON.parse(fixture(1000));
  assert.throws(() => catalogInfo(JSON.stringify({ ...raw, schema: 99 })), /schema/);
  raw.levels[999].id = raw.levels[0].id;
  assert.throws(() => catalogInfo(JSON.stringify(raw)), /duplicated/);
  raw.levels[999].id = "TP-1000";
  raw.levels[999].signature = raw.levels[0].signature;
  assert.throws(() => catalogInfo(JSON.stringify(raw)), /duplicated/);
});

function syntheticIO(count, at = () => {}, flags = "") {
  const root = resolve("synthetic-release-worktree"), paths = {
    root, lock: join(root, ".release-build.lock"), output: join(root, "release-dist"),
    stage: join(root, ".release-stage-proof"), catalog: join(root, "qa/catalog.json"),
  };
  paths.candidate = join(paths.output, "candidate");
  const commit = "a".repeat(40), bytes = fixture(count), data = new Map(), calls = [];
  let next = 0n;
  const put = (p, kind, payload) => data.set(p, { kind, payload, ino: ++next });
  const die = (code) => { throw Object.assign(Error(code), { code }); };
  const entry = (p) => data.get(p) ?? die("ENOENT");
  const create = (p, kind, payload) => {
    if (data.has(p)) die("EEXIST");
    if (entry(dirname(p)).kind !== "dir") die("ENOTDIR");
    put(p, kind, payload);
  };
  put(root, "dir"); put(join(root, "qa"), "dir"); put(paths.catalog, "file", bytes);
  const point = (event, where = "") => at(event, where, { data, put, paths });
  const fileSystem = {
    realpathSync(p) { return p; },
    lstatSync(p) {
      const e = entry(p);
      return { dev: 1n, ino: e.ino, size: e.payload?.length ?? 0,
        isDirectory: () => e.kind === "dir", isFile: () => e.kind === "file" };
    },
    readdirSync(p) {
      assert.equal(entry(p).kind, "dir");
      return [...data.keys()].filter((x) => x !== p && dirname(x) === p).map((x) => basename(x));
    },
    readFileSync(p) { assert.equal(entry(p).kind, "file"); return Buffer.from(entry(p).payload); },
    writeFileSync(p, value, { flag }) {
      assert.equal(flag, "wx"); create(p, "file", Buffer.from(value));
    },
    mkdirSync(p) { create(p, "dir"); point("mkdir", p); },
    mkdtempSync() { create(paths.stage, "dir"); return paths.stage; },
    linkSync(src, target) {
      point("link", target); create(target, "file", Buffer.from(entry(src).payload));
      calls.push("READY");
    },
    rmSync(p) {
      assert.equal(p, paths.stage);
      for (const k of data.keys())
        if (k === p || k.startsWith(p + sep)) data.delete(k);
    },
    rmdirSync(p) { assert.equal(p, paths.lock); data.delete(p); },
  };
  const spawn = (bin, args) => {
    if (bin === "git") {
      point("git", args.join(" "));
      if (args[0] === "status") return Buffer.alloc(0);
      if (args[0] === "ls-files") return Buffer.from(flags);
      if (args[1] === "--show-toplevel") return Buffer.from(root);
      if (args[0] === "rev-parse") return Buffer.from(commit);
      if (args[0] === "show") return bytes;
    } else if (args[1] === "scripts/catalog.mjs") calls.push("solver mock");
    else if (args[0] === "node_modules/typescript/bin/tsc") calls.push("tsc mock");
    else if (args[0] === "node_modules/vite/bin/vite.js") {
      calls.push("vite mock");
      const site = args.at(-1);
      assert.equal(site, join(paths.stage, "site"));
      put(site, "dir"); put(join(site, "index.html"), "file", Buffer.from("synthetic only"));
    } else assert.fail("unexpected subprocess");
  };
  return { paths, data, put, calls, io: localIO(root, { fileSystem, spawn }) };
}

test("production adapter fixture: 999 and hidden tracked changes invoke no builders", () => {
  const m = syntheticIO(999);
  assert.throws(() => buildRelease(m.io), /999\/1000/);
  assert.deepEqual(m.calls, []); assert.ok(!m.data.has(m.paths.output));
  for (const flag of ["S src/levels.ts\0", "h src/core.ts\0"]) {
    const a = syntheticIO(1000, undefined, flag);
    assert.throws(() => buildRelease(a.io), /assume-unchanged/);
    assert.deepEqual(a.calls, []);
  }
});

test("production adapter never replaces an intervening directory, file, or READY", () => {
  for (const target of ["candidate", "index", "marker"]) {
    let prior;
    const m = syntheticIO(1000, (event, where, { paths, put }) => {
      const candidate = paths.candidate, site = join(candidate, "site");
      if (target === "candidate" && event === "mkdir" && where === paths.output)
        put(prior = candidate, "dir");
      if (target === "index" && event === "mkdir" && where === site)
        put(prior = join(site, "index.html"), "file", Buffer.from("prior"));
      if (target === "marker" && event === "link")
        put(prior = join(candidate, "READY"), "file", Buffer.from("prior"));
    });
    assert.throws(() => buildRelease(m.io), /EEXIST/);
    assert.ok(m.data.has(prior));
    if (target !== "candidate") assert.equal(m.data.get(prior).payload.toString(), "prior");
    assert.ok(!m.calls.includes("READY"));
    assert.throws(() => m.io.verify());
  }
});

test("production adapter rejects late staging changes and late destination changes", () => {
  for (const where of ["stage", "candidate"]) {
    const m = syntheticIO(1000, (event, command, { paths, data, put }) => {
      const base = paths[where];
      if (event === "git" && command.startsWith("rev-parse") &&
        data.has(join(base, "receipt.json")) && !data.has(join(paths.candidate, "READY")))
        put(join(base, "site", "index.html"), "file", Buffer.from("late replacement"));
    });
    assert.throws(() => buildRelease(m.io), /receipt does not match/);
    assert.ok(!m.data.has(join(m.paths.candidate, "READY")));
    assert.throws(() => m.io.verify());
  }
});

test("only a full marker and actual manifest/site hashes pass read-only verification", () => {
  const m = syntheticIO(1000);
  buildRelease(m.io);
  assert.deepEqual(m.calls, ["solver mock", "tsc mock", "vite mock", "READY"]);
  assert.equal(m.io.verify().levels, 1000);
  assert.ok(!m.data.has(m.paths.stage));
  const site = join(m.paths.candidate, "site"), before = [...m.data.keys()];
  m.put(join(site, "index.html"), "file", Buffer.from("altered"));
  assert.throws(() => m.io.verify(), /receipt does not match/);
  assert.deepEqual([...m.data.keys()], before);
  for (const p of [m.paths.output, m.paths.candidate, site]) {
    const x = syntheticIO(1000); buildRelease(x.io); x.put(p, "link");
    assert.throws(() => x.io.verify(), /Invalid/);
  }
});

test("cleanup refuses to remove a stage whose directory identity changed", () => {
  const m = syntheticIO(1000, (event, command, { paths, data, put }) => {
    if (event === "git" && command.startsWith("rev-parse") &&
      data.has(join(paths.stage, "receipt.json"))) put(paths.stage, "dir");
  });
  assert.throws(() => buildRelease(m.io), /identity changed/);
  assert.ok(m.data.has(m.paths.stage));
  assert.ok(!m.data.has(join(m.paths.candidate, "READY")));
});

test("READY changed before or during exclusive linking cannot be reported as success", () => {
  for (const when of ["before-link", "during-link"]) {
    const m = syntheticIO(1000, (event, command, { paths, data, put }) => {
      const lateRoot = when === "before-link" && event === "git" &&
        command.startsWith("rev-parse") && data.has(join(paths.candidate, "receipt.json"));
      if (lateRoot || (when === "during-link" && event === "link"))
        put(join(paths.stage, "READY"), "file", Buffer.from("changed"));
    });
    assert.throws(() => buildRelease(m.io), /READY changed|READY marker does not match/);
    if (when === "before-link") assert.ok(!m.data.has(join(m.paths.candidate, "READY")));
    assert.throws(() => m.io.verify());
  }
});
