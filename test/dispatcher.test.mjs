import { indexCampaign } from "../src/campaign-nav.ts";
import { profile } from "../scripts/campaign-profile.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { levels, study, chapter } from "../src/levels.ts";
import { simulate, empty, normalize, validate } from "../src/core.ts";
import { solve } from "../src/solver.ts";
import { audit, signature } from "../scripts/catalog-core.mjs";
import {
  decode,
  fresh,
  loadSave,
  writeSave,
  KEY,
  LEGACY_KEY,
} from "../src/save.ts";
const run = (i, rows) =>
  simulate(levels[i], Object.assign(empty(levels[i]), rows));
test("tutorial and exact inclusive delivery", () => {
  const r = run(0, { A: ["H", "D"] });
  assert.equal(r.status, "won");
  assert.equal(r.frames.at(-1).tick, 2);
  assert.equal(run(0, { A: ["", "H"] }).problem.code, "late");
});
test("closed phase, alternate waits at origin or hub", () => {
  assert.equal(run(1, { A: ["H", "D", ""] }).problem.code, "phase");
  for (const p of [
    ["", "H", "D"],
    ["H", "", "D"],
  ])
    assert.equal(run(1, { A: p }).status, "won");
});
test("both bays and duration in transit", () => {
  for (const p of [
    ["", "H", "D"],
    ["S", "", "D"],
  ])
    assert.equal(run(2, { A: p }).status, "won");
  assert.equal(run(2, { A: ["S", "D", ""] }).problem.code, "moving");
});
test("all ticks in a multi-tick crossing must be open", () => {
  const l = structuredClone(levels[2]);
  l.lanes.find((e) => e.length === 2).phases = [0];
  const p = empty(l);
  p.A = ["S", "", "D"];
  assert.equal(simulate(l, p).problem.code, "phase");
});
test("snapshot collision blocks both movers deterministically; adjacent reservations accepted", () => {
  const p = { A: ["H", "C", "D", ""], B: ["H", "C", "E", ""] };
  const r = run(3, p);
  assert.equal(r.problem.code, "collision");
  assert.deepEqual(r.problem.boats, ["A", "B"]);
  assert.ok(r.frames.at(-1).hulls.every((h) => h.port === "H"));
  const other = structuredClone(levels[3]);
  other.boats.reverse();
  assert.deepEqual(simulate(other, p).problem, r.problem);
  assert.equal(run(3, { ...p, B: ["", "H", "C", "E"] }).status, "won");
});
test("opposing directions and overlapping crossing intervals share the physical lane", () => {
  const l = structuredClone(levels[0]);
  l.horizon = 3;
  l.lanes[0].length = 2;
  l.boats = [
    { id: "A", start: "A", goal: "H", due: 3 },
    { id: "B", start: "H", goal: "A", due: 3 },
  ];
  for (const t of [0, 1]) {
    const p = empty(l);
    p.A[0] = "H";
    p.B[t] = "A";
    assert.equal(simulate(l, p).problem.code, "collision");
  }
});
test("handoff needs one extra tick", () => {
  assert.equal(
    run(4, { A: ["H", "", ""], B: ["", "D", ""] }).problem.code,
    "transfer",
  );
  assert.equal(run(4, { A: ["H", "", ""], B: ["", "", "D"] }).status, "won");
});
test("no dependence on wall clock or mutated plan and previous frames", () => {
  const p = empty(levels[0]);
  p.A = ["H", "D"];
  const str = JSON.stringify(p),
    a = simulate(levels[0], p);
  assert.equal(JSON.stringify(p), str);
  assert.equal(a.frames[0].hulls[0].port, "A");
  assert.deepEqual(simulate(levels[0], p), a);
});
test("invalid route, bad plan save, deadline conflict and budget are distinct", () => {
  assert.equal(run(0, { A: ["D", ""] }).problem.code, "route");
  assert.equal(normalize(levels[0], { A: [{}, ""] }), null);
  const l = structuredClone(levels[0]);
  l.boats[0].due = 1;
  assert.equal(solve(l).plan, null);
  assert.throws(() => solve(levels[0], 1), /budget/);
});
test("bad/duplicate lane, impossible dependency cycle, out-of-map port rejected", () => {
  for (const mut of [
    (l) => l.lanes.push({ ...l.lanes[0] }),
    (l) => (l.boats[0].from = "A"),
    (l) => (l.ports[0].xy = [101, 2]),
  ]) {
    const l = structuredClone(levels[0]);
    mut(l);
    assert.throws(() => validate(l));
  }
});
test("canonical content ignores labels, map reflection, ordering, identifier names", () => {
  const l = structuredClone(levels[3]);
  l.title = "";
  l.id = "TP-0100";
  l.ports.forEach((p) => (p.xy[0] = 100 - p.xy[0]));
  l.ports.reverse();
  l.boats.reverse();
  for (const e of l.lanes) [e.a, e.b] = [e.b, e.a];
  l.lanes.reverse();
  l.boats[0].id = "Z";
  assert.equal(signature(l), signature(levels[3]));
  assert.throws(() => audit([levels[3], l]), /equivalent/);
});
test("all replay proofs from distinct independently solved levels", () => {
  const m = audit(levels);
  assert.equal(m.length, 1000);
  assert.equal(new Set(m.map((x) => x.signature)).size, 1000);
});
test("save rejects future/incompatible schema and read-only fallback preserves original", () => {
  const s = fresh(levels);
  s.selected = levels[1].id;
  s.entries[levels[1].id].plan.A = ["H", "", "D"];
  assert.deepEqual(decode(levels, JSON.stringify(s)), s);
  assert.throws(() => decode(levels, "{"));
  assert.throws(() => decode(levels, JSON.stringify({ ...s, version: 99 })));
  assert.equal(
    loadSave(levels, {
      getItem() {
        throw Error("private");
      },
    }).canWrite,
    false,
  );
  assert.equal(
    loadSave(levels, {
      getItem() {
        return "not-json";
      },
    }).canWrite,
    false,
  );
});

test("canonical windows ignore time not read by the engine, including across period changes", () => {
  const base = levels.find((l) => l.id === "TP-0001");
  const l = structuredClone(base);
  l.id = "TP-0100";
  l.lanes[0].phases = [0, 1, 2];
  for (const first of ["", "H", "D", "A"])
    for (const last of ["", "H", "D", "A"]) {
      assert.deepEqual(
        simulate(l, { A: [first, last] }),
        simulate(base, { A: [first, last] }),
      );
    }
  assert.equal(signature(l), signature(base));
  assert.deepEqual(solve(l).plan, solve(base).plan);
  assert.throws(() => audit([base, l]), /equivalent/);
  l.period = 2;
  for (const lane of l.lanes) lane.phases = [0, 1];
  assert.equal(signature(base), signature(l));
});
test("canonical windows include a late long crossing if its in-transit frame can differ", () => {
  const base = structuredClone(levels.find((l) => l.id === "TP-0003"));
  const l = structuredClone(base);
  l.lanes.find((e) => e.length === 2).phases = [0, 1, 2];
  const path = { A: ["", "", "S"] };
  assert.equal(simulate(base, path).frames.at(-1).hulls[0].eta, 4);
  assert.equal(simulate(l, path).problem.code, "phase");
  assert.notEqual(signature(l), signature(base));
  for (const variant of [base, l])
    assert.equal(simulate(variant, solve(variant).plan).status, "won");
});
test("reordering and inserting contracts keep selections, plans, and completion tied to ID", () => {
  const s = fresh(levels);
  const id = "TP-0002";
  s.selected = id;
  s.entries[id].plan.A = ["H", "", "D"];
  s.entries[id].completed = true;
  const added = { ...levels[2], id: "TP-9000" };
  const catalog = [added, levels[0], levels[2], levels[1], ...levels.slice(3)];
  const result = decode(catalog, JSON.stringify(s));
  assert.equal(result.selected, id);
  assert.deepEqual(result.entries[id], s.entries[id]);
  assert.equal(result.entries["TP-0003"].completed, false);
  assert.equal(result.entries[added.id].completed, false);
});
test("only the stale gameplay revision resets; downgrade is read-only", () => {
  const old = fresh(levels);
  const changedId = "TP-0002",
    keepId = "TP-0003";
  old.entries[changedId].plan.A = ["H", "", "D"];
  old.entries[keepId].plan.A = ["S", "", "D"];
  old.entries[changedId].completed = old.entries[keepId].completed = true;
  const revised = levels.map((l) =>
    l.id === changedId ? { ...l, version: l.version + 1 } : l,
  );
  const latest = decode(revised, JSON.stringify(old));
  assert.equal(latest.entries[changedId].revision, 2);
  assert.equal(latest.entries[changedId].completed, false);
  assert.deepEqual(latest.entries[changedId].plan, empty(revised[1]));
  assert.deepEqual(latest.entries[keepId], old.entries[keepId]);
  const rollback = loadSave(levels, { getItem: () => JSON.stringify(latest) });
  assert.equal(rollback.canWrite, false);
  assert.equal(rollback.value.entries[keepId].completed, true);
});
test("legacy V1 migration uses frozen descriptors, never the current array position", () => {
  const s = fresh(levels);
  s.selected = "TP-0002";
  for (const l of levels.slice(0, 5)) {
    s.entries[l.id].plan = solve(l).plan;
    s.entries[l.id].completed = true;
  }
  const old = {
    version: 1,
    selected: s.selected,
    entries: Object.fromEntries(
      Object.entries(s.entries).map(([id, { revision, ...record }]) => [
        id,
        { version: revision, ...record },
      ]),
    ),
  };
  const legacy = JSON.stringify(old);
  const storage = {
    getItem(key) {
      return key === LEGACY_KEY ? legacy : null;
    },
  };
  const moved = [...levels].reverse();
  assert.deepEqual(loadSave(moved, storage), { value: s, canWrite: true });
  // Emulate accidental reassignment at the same revision: both different
  // length-compatible plans are rejected; unrelated legacy progress survives.
  const swapped = moved.map((l) =>
    l.id === "TP-0002"
      ? { ...l, id: "TP-0003" }
      : l.id === "TP-0003"
        ? { ...l, id: "TP-0002" }
        : l,
  );
  const got = loadSave(swapped, storage);
  assert.equal(got.value.entries["TP-0002"].completed, false);
  assert.equal(got.value.entries["TP-0003"].completed, false);
  assert.equal(got.value.entries["TP-0005"].completed, true);
  const newer = loadSave(moved, {
    getItem: (key) => (key === KEY ? '{"version":9}' : legacy),
  });
  assert.equal(newer.canWrite, false);
  assert.equal(newer.value.entries["TP-0005"].completed, false);
});

test("old catalog may read known progress but cannot overwrite an unknown nonempty contract", () => {
  const later = [...levels, { ...levels[0], id: "TP-9000" }];
  const recent = fresh(later);
  recent.selected = "TP-9000";
  recent.entries["TP-9000"].completed = true;
  recent.entries["TP-9000"].plan.A = ["H", "D"];
  recent.entries["TP-0002"].completed = true;
  const original = JSON.stringify(recent);
  let bytes = original;
  const storage = {
    getItem: (key) => (key === KEY ? bytes : null),
    setItem: (key, value) => {
      assert.equal(key, KEY);
      bytes = value;
    },
  };
  const rollback = loadSave(levels, storage);
  assert.equal(rollback.canWrite, false);
  assert.equal(rollback.value.entries["TP-0002"].completed, true);
  rollback.value.entries["TP-0001"].plan.A[0] = "H";
  assert.equal(writeSave(levels, storage, { kind: "select", id: "TP-0002" }).status, "protected");
  assert.equal(bytes, original);
  assert.deepEqual(loadSave(later, storage), { value: recent, canWrite: true });
});
test("well-formed empty foreign records can coexist with current saves", () => {
  const recent = fresh(levels);
  for (const [entry, writable] of [
    [{ revision: 1, completed: false, plan: { A: ["", ""] } }, true],
    [{ revision: 1, completed: true, plan: { A: ["", ""] } }, false],
    [{ revision: 1, completed: false, plan: { A: ["H", ""] } }, false],
    [{ revision: 1, completed: false, plan: { A: [0, ""] } }, false],
    [{ revision: 1, completed: false, plan: { A: ["", ""], B: [""] } }, false],
    [
      { revision: 1, completed: false, plan: { A: ["", ""] }, rewards: 2 },
      false,
    ],
    [null, false],
  ]) {
    recent.entries["TP-9000"] = entry;
    const raw = JSON.stringify(recent);
    const storage = {
      getItem: (key) => (key === KEY ? raw : null),
      setItem: (_key, written) => {
        assert.equal(writable, true);
        assert.deepEqual(JSON.parse(written).entries["TP-9000"], entry);
      },
    };
    const old = loadSave(levels, storage);
    assert.equal(old.canWrite, writable);
    assert.equal(
      writeSave(levels, storage, { kind: "select", id: "TP-0002" }).status,
      writable ? "saved" : "protected",
    );
  }
});

test("all 1000 IDs are stable, revisions valid and every contract has a distinct objective", () => {
  assert.deepEqual(
    levels.map((l) => l.id).sort(),
    Array.from(
      { length: 1000 },
      (_, i) => "TP-" + String(i + 1).padStart(4, "0"),
    ),
  );
  assert.equal(study.size, 1000);
  assert.equal(new Set([...study.values()].map((x) => x.objective)).size, 1000);
  for (const l of levels)
    assert.ok(Number.isSafeInteger(l.version) && l.version >= 1);
});
test("nearby families play differently: 10 must avoid the shared path, 19 may use it twice", () => {
  const ten = levels.find((l) => l.id === "TP-0010");
  const nineteen = levels.find((l) => l.id === "TP-0019");
  assert.equal(
    simulate(ten, { A: ["H", "C", "D", ""], B: ["H", "", "C", "E"] }).problem
      .code,
    "phase",
  );
  for (const p of [
    { A: ["H", "U", "D", ""], B: ["H", "", "U", "E"] },
    { A: ["H", "V", "", "D"], B: ["H", "U", "E", ""] },
  ])
    assert.equal(simulate(nineteen, p).status, "won");
});
test("chapter contrasts: full tide wrap, two valid flanks and an obligatory handoff detour", () => {
  const level = (id) => levels.find((l) => l.id === id);
  const eight = level("TP-0008");
  assert.equal(simulate(eight, { A: ["B", "D", ""] }).status, "won");
  assert.equal(simulate(eight, { A: ["C", "", "D"] }).status, "won");
  const big = level("TP-0018");
  assert.equal(simulate(big, solve(big).plan).status, "won");
  const breakWrap = structuredClone(big);
  breakWrap.lanes.find((e) => e.length === 3).phases = [1, 3];
  assert.equal(solve(breakWrap).plan, null);
  const cap = level("TP-0024"),
    solution = solve(cap).plan;
  assert.equal(simulate(cap, solution).status, "won");
  assert.equal(
    simulate(cap, { ...solution, B: ["", "", "D", "", ""] }).problem.code,
    "transfer",
  );
  assert.equal(
    simulate(cap, { ...solution, C: ["J", "H", "", "", "E"] }).problem.code,
    "collision",
  );
  const without = structuredClone(cap);
  without.lanes = without.lanes.filter((e) => e.a !== "V" && e.b !== "V");
  assert.equal(solve(without).plan, null);
});

const at = (n) =>
  levels.find((l) => l.id === "TP-" + String(n).padStart(4, "0"));
const fills = (l, rows) =>
  Object.fromEntries(
    l.boats.map((b) => {
      const orders = Array(l.horizon).fill("");
      for (const [tick, dst] of Object.entries(rows[b.id] ?? {}))
        orders[Number(tick)] = dst;
      return [b.id, orders];
    }),
  );
const play = (n, rows) => simulate(at(n), fills(at(n), rows));

test("chapter identities remain distinct; local periods are not a cosmetic change", () => {
  for (const [id, number, name] of [
    ["TP-0001", "01", "Первые воды"],
    ["TP-0024", "03", "Три маршрута"],
    ["TP-0025", "04", "Узкие окна"],
    ["TP-0033", "05", "Перекрёстки"],
    ["TP-0041", "06", "Ночные пересадки"],
    ["TP-0048", "06", "Ночные пересадки"],
  ])
    assert.deepEqual(chapter(id), { number, name });
  for (const [id, p] of [
    [26, 3],
    [29, 5],
    [40, 6],
    [45, 6],
    [48, 5],
  ])
    assert.equal(at(id).period, p);
  assert.equal(play(26, { A: { 2: "H", 4: "B" } }).status, "won");
  const three = at(26);
  const four = { ...three, period: 4 };
  const samePlan = fills(three, { A: { 2: "H", 4: "B" } });
  validate(three);
  validate(four);
  assert.equal(simulate(three, samePlan).status, "won");
  assert.equal(simulate(four, samePlan).problem.code, "phase");
  assert.notEqual(signature(three), signature(four));
});

test("phase order, not availability alone: reserve a bridge before arrival and sacrifice an individual optimum", () => {
  assert.equal(
    play(27, { A: { 0: "H", 1: "J", 3: "E" }, B: { 0: "J", 2: "D" } }).problem
      .code,
    "collision",
  );
  assert.equal(
    play(27, { A: { 0: "H", 1: "J", 3: "E" }, B: { 3: "J", 5: "D" } }).status,
    "won",
  );
  assert.equal(
    play(32, { A: { 0: "K", 1: "D" }, B: { 1: "K", 5: "A" } }).problem.code,
    "collision",
  );
  assert.equal(
    play(32, { A: { 0: "H", 1: "J", 3: "D" }, B: { 1: "K", 5: "A" } }).status,
    "won",
  );
});

test("same berth and crossing strokes do not create fictional collision; fork only after handoff", () => {
  assert.equal(
    play(31, { A: { 0: "H", 2: "D" }, B: { 0: "H", 2: "E" } }).status,
    "won",
  );
  assert.equal(
    play(39, { A: { 0: "J", 2: "D" }, B: { 0: "K", 1: "E" } }).status,
    "won",
  );
  const fork = { A: { 0: "H" }, B: { 3: "D" }, C: { 3: "E" } };
  assert.equal(play(28, fork).status, "won");
  assert.equal(play(28, { ...fork, C: { 2: "E" } }).problem.code, "transfer");
});

test("count the last window rather than the printed deadline", () => {
  const ontime = {
    A: { 0: "H", 1: "J", 2: "D" },
    B: { 3: "J", 4: "E" },
    C: { 0: "J", 2: "F" },
  };
  assert.equal(play(38, ontime).status, "won");
  assert.deepEqual(
    play(38, { ...ontime, B: { 0: "J", 4: "E" }, C: { 3: "J" } }).problem.boats,
    ["C"],
  );
  const short = play(43, {
    A: { 0: "H", 1: "K", 2: "J", 3: "D" },
    B: { 0: "H", 2: "A" },
  });
  const later = play(43, {
    A: { 0: "H", 1: "J", 3: "D" },
    B: { 3: "H", 5: "A" },
  });
  assert.equal(short.status, "won");
  assert.equal(short.frames.at(-1).tick, 4);
  assert.equal(later.status, "won");
  assert.equal(later.frames.at(-1).tick, 6);
});

test("the final deadline is inclusive; early shared exits and delayed handoffs are distinguished", () => {
  const horizon = at(45),
    proof = solve(horizon).plan;
  assert.equal(simulate(horizon, proof, 11).status, "planned");
  assert.equal(simulate(horizon, proof, 12).frames.at(-1).tick, 12);
  assert.equal(
    play(46, { A: { 0: "H" }, B: { 3: "J", 4: "D" }, C: { 0: "J", 3: "H" } })
      .problem.code,
    "collision",
  );
  const one = play(47, { A: { 0: "H" }, B: { 2: "J" }, C: { 4: "D" } });
  const two = play(47, { A: { 1: "H" }, B: { 3: "J" }, C: { 5: "D" } });
  assert.equal(one.status, "won");
  assert.equal(one.frames.at(-1).tick, 6);
  assert.equal(two.status, "won");
  assert.equal(two.frames.at(-1).tick, 7);
  const cap = {
    A: { 0: "H", 1: "J" },
    B: { 5: "D" },
    C: { 0: "J", 2: "D", 4: "E" },
  };
  assert.equal(play(48, cap).status, "won");
  assert.equal(
    play(48, { ...cap, C: { 0: "J", 5: "D" } }).problem.code,
    "collision",
  );
});

test("an open gate cannot accept a different courier's letter or a departed boat", () => {
  assert.equal(
    play(51, { A: { 0: "H" }, B: { 2: "D" }, C: { 0: "H" } }).problem.code,
    "transfer",
  );
  assert.equal(
    play(51, { A: { 0: "H" }, B: { 4: "D" }, C: { 0: "H" } }).status,
    "won",
  );
  assert.equal(
    play(62, { A: { 0: "H", 2: "J" }, B: { 1: "J", 4: "D" } }).problem.code,
    "finished",
  );
  assert.equal(
    play(62, { A: { 0: "H" }, B: { 1: "J", 4: "D" } }).status,
    "won",
  );
});
test("a printed two-phase window cannot carry a three-tick crossing", () => {
  assert.equal(play(52, { A: { 0: "H" } }).problem.code, "phase");
  assert.equal(play(52, { A: { 0: "K", 1: "D" } }).status, "won");
});
test("the second receiver shares a channel in 56 but can take a detour in 63", () => {
  const share = { A: { 0: "H" }, B: { 2: "J", 3: "D" }, C: { 2: "J", 4: "E" } };
  assert.equal(play(56, share).problem.code, "collision");
  assert.equal(play(56, { ...share, C: { 3: "J", 4: "E" } }).status, "won");
  assert.equal(
    play(63, { A: { 0: "H" }, B: { 2: "J", 4: "D" }, C: { 2: "K", 3: "E" } })
      .status,
    "won",
  );
});
test("the obstacle at 58 is an occupied interval, not simultaneous dispatch", () => {
  assert.equal(
    play(58, { A: { 0: "J", 1: "K", 3: "D" }, B: { 0: "J", 2: "H" } }).problem
      .code,
    "collision",
  );
  assert.equal(
    play(58, { A: { 0: "J", 1: "K", 3: "D" }, B: { 3: "J", 5: "H" } }).status,
    "won",
  );
});

test("curation distinguishes route families from waits, deadlocks, and post-win commands", () => {
  const profiles = levels.slice(72, 96).map((l) => profile(l));
  const selected = (n) =>
    profiles.find((x) => x.id === "TP-" + String(n).padStart(4, "0"));
  assert.equal(profiles.length, 24);
  assert.equal(profiles.filter((x) => x.routeFamilies >= 2).length, 13);
  assert.equal(selected(73).routeFamilies, 2);
  assert.equal(selected(73).schedules, 5);
  assert.equal(selected(74).schedules, 1);
  assert.equal(selected(79).routeFamilies, 3);
  assert.ok(selected(79).handoffRejected > 0);
  assert.equal(selected(83).collisionRejected, 1);
  assert.equal(selected(91).minTotalIdleBeforeDelivery, 19);
  assert.equal(selected(95).routeFamilies, 5);
  assert.equal(selected(95).schedules, 47);
  assert.ok(selected(95).collisionRejected > 0);
  for (const x of profiles)
    for (const sample of x.representatives) {
      for (const orders of Object.values(sample.plan))
        assert.ok(orders.slice(sample.finish).every((x) => x === ""));
    }
});

test("a brief match at the decisive opening rejects early transfer then allows a true alternative", () => {
  const early = play(88, { A: { 0: "H" }, B: { 3: "J" }, C: { 4: "D" } });
  assert.equal(early.problem.code, "transfer");
  assert.equal(
    play(88, { A: { 0: "H" }, B: { 3: "J" }, C: { 5: "K", 6: "D" } }).status,
    "won",
  );
  for (const a of [{ 0: "H" }, { 0: "K", 2: "H" }]) {
    assert.equal(
      play(96, { A: a, B: { 4: "J", 6: "D" }, C: { 4: "U", 5: "J", 7: "E" } })
        .status,
      "won",
    );
  }
});

test("fifth batch has actual route alternatives, not merely shifted starts", () => {
  const p = (n) => profile(at(n));
  const newProfiles = levels.slice(96, 120).map((l) => profile(l));
  assert.equal(newProfiles.length, 24);
  assert.ok(newProfiles.filter((x) => x.routeFamilies >= 2).length >= 20);
  assert.equal(p(97).routeFamilies, 3);
  assert.equal(p(99).schedules, 1);
  assert.equal(p(101).routeFamilies, 2);
  assert.equal(p(106).schedules, 1);
  assert.equal(p(117).routeFamilies, 4);
  assert.equal(p(119).routeFamilies, 3);
  assert.equal(p(120).routeFamilies, 2);
  assert.equal(p(120).collisionRejected, 2);
});
test("the fifth milestone keeps a genuine late alternate and finish at the shared landing boundary", () => {
  const short = play(101, {
    A: { 1: "J", 2: "K", 4: "D" },
    B: { 0: "K", 1: "S", 2: "H", 4: "A" },
  });
  const long = play(101, {
    A: { 1: "J", 2: "K", 4: "D" },
    B: { 0: "K", 6: "J", 8: "H", 9: "A" },
  });
  assert.equal(short.status, "won");
  assert.equal(short.frames.at(-1).tick, 5);
  assert.equal(long.status, "won");
  assert.equal(long.frames.at(-1).tick, 10);
  assert.equal(
    play(99, { A: { 0: "H", 2: "D" }, B: { 0: "H" } }).status,
    "won",
  );
  assert.equal(
    play(99, { A: { 0: "H", 3: "D" }, B: { 0: "H" } }).problem.code,
    "late",
  );
});

test("TP-0114 links the choice of opposing paths to the sender's real handoff", () => {
  const other = at(104),
    fixed = at(114);
  assert.notEqual(signature(other), signature(fixed));
  assert.ok(other.boats.every((b) => !b.from));
  assert.equal(fixed.boats.find((b) => b.id === "B").from, "A");
  const quick = { A: { 0: "H" }, B: { 3: "J", 5: "D" }, C: { 0: "K", 4: "H" } };
  const detour = {
    A: { 0: "S", 2: "H" },
    B: { 4: "K", 5: "D" },
    C: { 0: "J", 3: "H" },
  };
  assert.equal(play(114, quick).status, "won");
  assert.equal(play(114, detour).status, "won");
  assert.equal(play(114, { ...detour, B: quick.B }).problem.code, "transfer");
  assert.equal(play(114, { ...quick, C: detour.C }).problem.code, "collision");
});
test("revision 2 invalidates only the prior TP-0114 plan and completion", () => {
  const saved = fresh(levels);
  const id = "TP-0114",
    keep = "TP-0104";
  saved.selected = id;
  saved.entries[id] = {
    revision: 1,
    completed: true,
    plan: {
      A: ["H", "J", "", "D", "", "", "", "", ""],
      B: ["", "K", "H", "", "A", "", "", "", ""],
      C: ["", "E", "", "", "", "", "", "", ""],
    },
  };
  saved.entries[keep].plan = solve(at(104)).plan;
  saved.entries[keep].completed = true;
  const migrated = decode(levels, JSON.stringify(saved));
  assert.equal(migrated.selected, id);
  assert.deepEqual(migrated.entries[id], {
    revision: 2,
    completed: false,
    plan: empty(at(114)),
  });
  assert.deepEqual(migrated.entries[keep], saved.entries[keep]);
});

test("navigation keeps an exact full ID index and at most eight contracts per group", () => {
  const { groups, byId } = indexCampaign(levels, chapter);
  assert.equal(byId.size, 1000);
  assert.equal(groups.size, 125);
  assert.ok([...groups.values()].every((g) => g.entries.length === 8));
  assert.equal(byId.get("TP-0120").group.number, "15");
  for (const [id, group] of [
    ["TP-0121", "16"],
    ["TP-0128", "16"],
    ["TP-0129", "17"],
    ["TP-0136", "17"],
    ["TP-0137", "18"],
    ["TP-0144", "18"],
    ["TP-0145", "19"],
    ["TP-0152", "19"],
    ["TP-0153", "20"],
    ["TP-0160", "20"],
    ["TP-0161", "21"],
    ["TP-0168", "21"],
    ["TP-0169", "22"],
    ["TP-0176", "22"],
    ["TP-0177", "23"],
    ["TP-0184", "23"],
    ["TP-0185", "24"],
    ["TP-0192", "24"],
    ["TP-0193", "25"],
    ["TP-0200", "25"],
    ["TP-0201", "26"],
    ["TP-0208", "26"],
    ["TP-0209", "27"],
    ["TP-0216", "27"],
    ["TP-0217", "28"],
    ["TP-0224", "28"],
    ["TP-0225", "29"],
    ["TP-0232", "29"],
    ["TP-0233", "30"],
    ["TP-0240", "30"],
    ["TP-0241", "31"],
    ["TP-0248", "31"],
    ["TP-0249", "32"],
    ["TP-0256", "32"],
    ["TP-0257", "33"],
    ["TP-0264", "33"],
    ["TP-0265", "34"],
    ["TP-0272", "34"],
    ["TP-0273", "35"],
    ["TP-0280", "35"],
    ["TP-0281", "36"],
    ["TP-0288", "36"],
    ["TP-0289", "37"],
    ["TP-0296", "37"],
    ["TP-0297", "38"],
    ["TP-0304", "38"],
    ["TP-0305", "39"],
    ["TP-0312", "39"],
    ["TP-0313", "40"],
    ["TP-0320", "40"],
    ["TP-0321", "41"],
    ["TP-0328", "41"],
    ["TP-0329", "42"],
    ["TP-0336", "42"],
    ["TP-0337", "43"],
    ["TP-0344", "43"],
    ["TP-0345", "44"],
    ["TP-0352", "44"],
    ["TP-0353", "45"],
    ["TP-0360", "45"],
    ["TP-0361", "46"],
    ["TP-0368", "46"],
    ["TP-0369", "47"],
    ["TP-0376", "47"],
    ["TP-0377", "48"],
    ["TP-0384", "48"],
    ["TP-0385", "49"],
    ["TP-0392", "49"],
    ["TP-0393", "50"],
    ["TP-0400", "50"],
    ["TP-0401", "51"],
    ["TP-0408", "51"],
    ["TP-0409", "52"],
    ["TP-0416", "52"],
    ["TP-0417", "53"],
    ["TP-0424", "53"],
    ["TP-0425", "54"],
    ["TP-0432", "54"],
    ["TP-0433", "55"],
    ["TP-0440", "55"],
    ["TP-0441", "56"],
    ["TP-0448", "56"],
    ["TP-0449", "57"],
    ["TP-0456", "57"],
    ["TP-0457", "58"],
    ["TP-0464", "58"],
    ["TP-0465", "59"],
    ["TP-0472", "59"],
    ["TP-0473", "60"],
    ["TP-0480", "60"],
    ["TP-0481", "61"],
    ["TP-0488", "61"],
    ["TP-0489", "62"],
    ["TP-0496", "62"],
    ["TP-0497", "63"],
    ["TP-0504", "63"],
    ["TP-0505", "64"],
    ["TP-0512", "64"],
    ["TP-0513", "65"],
    ["TP-0520", "65"],
    ["TP-0521", "66"],
    ["TP-0528", "66"],
    ["TP-0529", "67"],
    ["TP-0536", "67"],
    ["TP-0537", "68"],
    ["TP-0544", "68"],
    ["TP-0545", "69"],
    ["TP-0552", "69"],
    ["TP-0553", "70"],
    ["TP-0560", "70"],
    ["TP-0561", "71"],
    ["TP-0568", "71"],
    ["TP-0569", "72"],
    ["TP-0576", "72"],
    ["TP-0577", "73"],
    ["TP-0584", "73"],
    ["TP-0585", "74"],
    ["TP-0592", "74"],
    ["TP-0593", "75"],
    ["TP-0600", "75"],
    ["TP-0601", "76"],
    ["TP-0608", "76"],
    ["TP-0609", "77"],
    ["TP-0616", "77"],
    ["TP-0617", "78"],
    ["TP-0624", "78"],
    ["TP-0625", "79"],
    ["TP-0632", "79"],
    ["TP-0633", "80"],
    ["TP-0640", "80"],
    ["TP-0641", "81"],
    ["TP-0648", "81"],
    ["TP-0649", "82"],
    ["TP-0656", "82"],
    ["TP-0657", "83"],
    ["TP-0664", "83"],
    ["TP-0665", "84"],
    ["TP-0672", "84"],
    ["TP-0673", "85"],
    ["TP-0680", "85"],
    ["TP-0681", "86"],
    ["TP-0688", "86"],
    ["TP-0689", "87"],
    ["TP-0696", "87"],
    ["TP-0697", "88"],
    ["TP-0704", "88"],
    ["TP-0705", "89"],
    ["TP-0712", "89"],
    ["TP-0713", "90"],
    ["TP-0720", "90"],
    ["TP-0721", "91"],
    ["TP-0728", "91"],
    ["TP-0729", "92"],
    ["TP-0736", "92"],
    ["TP-0737", "93"],
    ["TP-0744", "93"],
    ["TP-0745", "94"],
    ["TP-0752", "94"],
    ["TP-0753", "95"],
    ["TP-0760", "95"],
    ["TP-0761", "96"],
    ["TP-0768", "96"],
    ["TP-0769", "97"],
    ["TP-0776", "97"],
    ["TP-0777", "98"],
    ["TP-0784", "98"],
    ["TP-0785", "99"],
    ["TP-0792", "99"],
    ["TP-0793", "100"],
    ["TP-0800", "100"],
    ["TP-0801", "101"],
    ["TP-0808", "101"],
    ["TP-0809", "102"],
    ["TP-0816", "102"],
    ["TP-0817", "103"],
    ["TP-0824", "103"],
    ["TP-0825", "104"],
    ["TP-0832", "104"],
    ["TP-0833", "105"],
    ["TP-0840", "105"],
    ["TP-0841","106"],
    ["TP-0848","106"],
    ["TP-0849","107"],
    ["TP-0856","107"],
    ["TP-0857","108"],
    ["TP-0864","108"],
    ["TP-0865","109"],
    ["TP-0872","109"],
    ["TP-0873","110"],
    ["TP-0880","110"],
    ["TP-0881","111"],
    ["TP-0888","111"],
    ["TP-0889","112"],
    ["TP-0896","112"],
    ["TP-0897","113"],
    ["TP-0904","113"],
    ["TP-0905","114"],
    ["TP-0912","114"],
    ["TP-0913","115"],
    ["TP-0920","115"],
    ["TP-0921","116"],
    ["TP-0928","116"],
    ["TP-0929","117"],
    ["TP-0936","117"],
    ["TP-0937","118"],
    ["TP-0944","118"],
    ["TP-0945","119"],
    ["TP-0952","119"],
    ["TP-0953","120"],
    ["TP-0960","120"],
    ["TP-0961","121"],
    ["TP-0968","121"],
    ["TP-0969","122"],
    ["TP-0976","122"],
    ["TP-0977","123"],
    ["TP-0984","123"],
    ["TP-0985","124"],
    ["TP-0992","124"],
    ["TP-0993","125"],
    ["TP-1000","125"],
  ]) {
    assert.equal(byId.get(id).group.number, group);
  }
  assert.equal(byId.get("TP-0001").group.number, "01");
});
