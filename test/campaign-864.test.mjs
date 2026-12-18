import { test } from "node:test";
import assert from "node:assert/strict";
import { empty, simulate } from "../src/core.ts";
import { solve } from "../src/solver.ts";
import { levels } from "../src/levels.ts";

// These are authored choices, including losing ones; only the catalog manifests solver witnesses.
// prettier-ignore
const cases = [
 [841,{A:{1:'H',3:'D'}},['won',4]],[841,{A:{0:'J',2:'H',3:'K',4:'D'}},['won',6]],[841,{A:{0:'H'}},['phase',0]],
 [842,{A:{0:'H',1:'K'},B:{0:'K',3:'H'}},['won',5]],[842,{A:{0:'H',3:'K'},B:{0:'K',1:'H'}},['won',5]],[842,{A:{0:'H',1:'K'},B:{0:'K',1:'S',2:'H'}},['won',3]],[842,{A:{0:'H',1:'K'},B:{0:'K',2:'H'}},['collision',2]],
 [843,{A:{2:'D'},B:{0:'H'},C:{4:'D',5:'E'}},['won',6]],[843,{A:{3:'K',4:'D'},B:{0:'J',1:'H'},C:{4:'E'}},['won',5]],[843,{A:{3:'K',4:'D'},B:{0:'J',1:'H'},C:{4:'D',5:'E'}},['collision',4]],
 [844,{A:{0:'H'},B:{3:'R'},C:{5:'E'}},['won',6]],[844,{A:{0:'K',1:'H'},B:{3:'J',4:'R'},C:{6:'S',7:'E'}},['won',8]],[844,{A:{0:'K',1:'H'},B:{3:'J',4:'R'},C:{5:'E'}},['transfer',5]],
 [845,{A:{0:'D'},B:{0:'H'},C:{3:'E'}},['won',4]],[845,{A:{0:'D'},B:{1:'H'},C:{4:'K',5:'E'}},['won',6]],[845,{A:{0:'D'},B:{1:'H'},C:{3:'E'}},['transfer',3]],[845,{A:{0:'D'},B:{1:'H'},C:{4:'E'}},['phase',4]],
 [846,{A:{0:'D'}},['won',3]],[846,{A:{1:'H',2:'J',3:'D'}},['won',5]],[846,{A:{2:'H',3:'K',4:'D'}},['won',5]],[846,{A:{2:'H',3:'J'}},['phase',3]],
 [847,{A:{1:'H',4:'D'},B:{0:'H',2:'D'}},['won',6]],[847,{A:{1:'H',2:'K',3:'D'},B:{0:'H',2:'D'}},['won',4]],[847,{A:{1:'H',2:'D'},B:{0:'H',2:'D'}},['collision',2]],
 [848,{A:{0:'K',1:'D'},B:{0:'K',2:'E'},C:{1:'S',3:'R'}},['won',4]],[848,{A:{0:'S',2:'D'},B:{0:'K',2:'E'},C:{1:'K',2:'R'}},['won',4]],[848,{A:{0:'K',1:'D'},B:{0:'K',2:'E'},C:{1:'K',2:'R'}},['collision',1]],[848,{A:{0:'S',2:'D'},B:{0:'K',2:'E'},C:{1:'S',3:'R'}},['collision',2]],
 [849,{"A":{"0":"H","2":"D"},"B":{"0":"H","1":"R"}},["won",3]],
 [849,{"A":{"0":"H","2":"D"},"B":{"2":"J","3":"R"}},["won",4]],
 [849,{"A":{"1":"K","2":"D"},"B":{"2":"H","3":"R"}},["won",4]],
 [849,{"A":{"0":"H","2":"D"},"B":{"2":"H","3":"R"}},["collision",2]],
 [850,{"A":{"0":"H","1":"D"}},["won",4]],
 [850,{"A":{"0":"H","2":"S","3":"D"}},["won",5]],
 [850,{"A":{"1":"S","3":"D"}},["won",5]],
 [850,{"A":{"1":"S","2":"D"}},["moving",2]],
 [851,{"A":{"0":"H"},"B":{"2":"D"},"C":{"0":"D","2":"R"}},["won",4]],
 [851,{"A":{"0":"H"},"B":{"2":"D"},"C":{"2":"K","3":"R"}},["won",4]],
 [851,{"A":{"0":"J","2":"H"},"B":{"4":"D"},"C":{"2":"D","4":"R"}},["won",6]],
 [851,{"A":{"0":"H"},"B":{"2":"D"},"C":{"2":"D","4":"R"}},["collision",2]],
 [852,{"A":{"2":"D"},"B":{"0":"D","2":"E"}},["won",4]],
 [852,{"A":{"0":"D"},"B":{"2":"D","4":"K","5":"E"}},["won",6]],
 [852,{"A":{"0":"D"},"B":{"2":"D","4":"E"}},["phase",4]],
 [852,{"A":{"0":"D"},"B":{"1":"D"}},["collision",1]],
 [853,{"A":{"3":"H","6":"D"},"B":{"4":"S","6":"E"}},["won",7]],
 [853,{"A":{"0":"J","2":"D"},"B":{"4":"S","6":"E"}},["won",7]],
 [853,{"A":{"3":"H","6":"D"},"B":{"1":"E"}},["won",7]],
 [853,{"A":{"2":"H"},"B":{"4":"S","6":"E"}},["phase",2]],
 [854,{"A":{"0":"D","1":"E"},"B":{"1":"D","2":"E"},"C":{"0":"D","1":"R"}},["won",3]],
 [854,{"A":{"0":"D","1":"E"},"B":{"0":"S","1":"E"},"C":{"0":"D","1":"R"}},["won",3]],
 [854,{"A":{"0":"D","1":"E"},"B":{"0":"D","2":"E"},"C":{"0":"D","1":"R"}},["collision",0]],
 [855,{"A":{"0":"H","1":"E"}},["won",3]],
 [855,{"A":{"1":"K","2":"E"}},["won",3]],
 [855,{"A":{"0":"S","2":"E"}},["won",4]],
 [855,{"A":{"0":"H","2":"K","3":"E"}},["phase",3]],
 [856,{"A":{"0":"H"},"B":{"2":"D"},"C":{"3":"D","4":"E"}},["won",5]],
 [856,{"A":{"0":"J","1":"H"},"B":{"3":"D"},"C":{"3":"K","4":"E"}},["won",5]],
 [856,{"A":{"0":"J","1":"H"},"B":{"3":"D"},"C":{"3":"D","4":"E"}},["collision",3]],
 [857,{"A":{"0":"H","1":"D"},"B":{"0":"H","2":"D","3":"E"},"C":{"0":"H","1":"K"}},["won",4]],
 [857,{"A":{"0":"H","1":"D"},"B":{"0":"H","2":"D","3":"E"},"C":{"1":"S","2":"K"}},["won",4]],
 [857,{"A":{"0":"H","1":"D"},"B":{"0":"H","2":"D","3":"E"},"C":{"1":"H","2":"K"}},["collision",1]],
 [857,{"A":{"0":"H","1":"D","3":"E"},"B":{"0":"H","2":"D","3":"E"},"C":{"0":"H","1":"K"}},["finished",3]],
 [858,{"A":{"0":"H"},"B":{"4":"A"},"C":{"2":"A"}},["won",6]],
 [858,{"A":{"0":"J","1":"H"},"B":{"3":"K","4":"A"},"C":{"2":"A"}},["won",5]],
 [858,{"A":{"0":"H"},"B":{"3":"A"},"C":{"2":"S","3":"A"}},["won",5]],
 [858,{"A":{"0":"H"},"B":{"3":"A"},"C":{"2":"A"}},["collision",3]],
 [859,{"A":{"0":"H","2":"D"}},["won",5]],
 [859,{"A":{"0":"H","1":"K","3":"D"}},["won",4]],
 [859,{"A":{"1":"J","3":"D"}},["won",5]],
 [859,{"A":{"0":"H","1":"D"}},["phase",1]],
 [860,{"A":{"0":"S","1":"D"},"B":{"2":"H"},"C":{"0":"D","1":"R"}},["won",3]],
 [860,{"A":{"2":"D"},"B":{"0":"S","1":"H"},"C":{"0":"D","1":"R"}},["won",3]],
 [860,{"A":{"0":"D"},"B":{"2":"H"},"C":{"0":"K","1":"R"}},["won",3]],
 [860,{"A":{"0":"D"},"B":{"2":"H"},"C":{"0":"D","1":"R"}},["collision",0]],
 [861,{"A":{"0":"H"},"B":{"2":"R"},"C":{"5":"E"}},["won",6]],
 [861,{"A":{"0":"J","2":"H"},"B":{"4":"K","5":"R"},"C":{"7":"E"}},["won",8]],
 [861,{"A":{"0":"J","2":"H"},"B":{"4":"R"},"C":{"7":"E"}},["phase",4]],
 [861,{"A":{"0":"J","2":"H"},"B":{"4":"K","5":"R"},"C":{"6":"E"}},["transfer",6]],
 [862,{"A":{"0":"D"},"B":{"0":"E"}},["won",1]],
 [862,{"A":{"1":"E","2":"D"},"B":{"1":"D","3":"E"}},["won",4]],
 [862,{"A":{"1":"E","3":"D"},"B":{"1":"D","2":"E"}},["won",4]],
 [862,{"A":{"1":"E","2":"D"},"B":{"1":"D","2":"E"}},["collision",2]],
 [863,{"A":{"0":"H","2":"D"},"B":{"2":"J","3":"A"}},["won",4]],
 [863,{"A":{"2":"H","3":"K","4":"D"},"B":{"2":"H","4":"A"}},["won",6]],
 [863,{"A":{"0":"H","2":"D"},"B":{"2":"H","4":"A"}},["collision",2]],
 [864,{"A":{"0":"R"},"B":{"3":"D"},"C":{"5":"H","6":"E"}},["won",7]],
 [864,{"A":{"0":"S","2":"R"},"B":{"4":"H","5":"D"},"C":{"3":"R","4":"E"}},["won",6]],
 [864,{"A":{"0":"R"},"B":{"3":"D"},"C":{"3":"K","4":"E"}},["won",5]],
 [864,{"A":{"0":"S","2":"R"},"B":{"4":"H","5":"D"},"C":{"3":"K","4":"E"}},["won",6]],
 [864,{"A":{"0":"R"},"B":{"3":"D"},"C":{"3":"R","4":"E"}},["collision",3]],
 [864,{"A":{"0":"S","2":"R"},"B":{"4":"H","5":"D"},"C":{"5":"H","6":"E"}},["collision",5]],
 [847,{"A":{"1":"H","2":"D"},"B":{"0":"H","2":"K","3":"D"}},["won",4]],
 [851,{"A":{"0":"H"},"B":{"2":"D"},"C":{"1":"D","4":"R"}},["collision",2]],
 [852,{"A":{"0":"D"},"B":{"2":"D","5":"E"}},["won",6]],
];

function execute(n, orders) {
  const level = levels[n - 1];
  assert.equal(level.id, `TP-${String(n).padStart(4, "0")}`);
  const plan = empty(level);
  for (const [hull, row] of Object.entries(orders)) {
    for (const tick of Object.keys(row)) assert.ok(Number(tick) < level.horizon, `${n} ${hull} command outside the UI: ${tick}`);
    Object.assign(plan[hull], row);
  }
  return simulate(level, plan);
}

const outcome = (r) => r.status === "won"
  ? ["won", r.frames.at(-1).tick]
  : [r.problem?.code, r.problem?.tick];

for (const [n, orders, expected] of cases) {
  test(`TP-${n}: ${JSON.stringify(orders)} → ${expected.join(":")}`, () => {
    assert.deepEqual(outcome(execute(n, orders)), expected);
  });
}

// Keep independent variant audits out of the runtime and make the most useful contrasts executable.
const comparisons = [
  [
    845,
    519,
    {
      "A": {
        "0": "D"
      },
      "B": {
        "1": "H"
      },
      "C": {
        "4": "K",
        "5": "E"
      }
    },
    {
      "A": {
        "4": "D"
      },
      "B": {
        "0": "E"
      },
      "C": {
        "1": "H"
      }
    },
    [
      "won",
      6
    ],
    [
      "phase",
      4
    ],
    "Новый поздний получатель использует отдельный берег после пересечения"
  ],
  [
    850,
    675,
    {
      "A": {
        "0": "H",
        "1": "S",
        "2": "D"
      }
    },
    {
      "A": {
        "0": "H",
        "1": "S",
        "2": "D"
      }
    },
    [
      "phase",
      1
    ],
    [
      "won",
      3
    ],
    "На новом южном переходе два поздних подхода встречают другое окно"
  ],
  [
    853,
    692,
    {
      "A": {
        "0": "J",
        "2": "D"
      },
      "B": {
        "0": "S",
        "1": "E"
      }
    },
    {
      "A": {
        "0": "H",
        "2": "D"
      },
      "B": {
        "0": "S",
        "1": "E"
      }
    },
    [
      "phase",
      0
    ],
    [
      "won",
      3
    ],
    "Старый ранний юг не заменяет новый длинный пролив через границу цикла"
  ],
  [
    859,
    579,
    {
      "A": {
        "0": "H",
        "1": "K",
        "2": "D"
      }
    },
    {
      "A": {
        "0": "H",
        "1": "K",
        "2": "D"
      }
    },
    [
      "moving",
      2
    ],
    [
      "won",
      3
    ],
    "Старая короткая Коса уже причалила к продолжению, новая ещё в проливе"
  ]
];
for (const [n, old, currentPlan, oldPlan, currentOutcome, oldOutcome, reason] of comparisons) {
  test(`TP-${n} / TP-${old}: ${reason}`, () => {
    assert.deepEqual(outcome(execute(n, currentPlan)), currentOutcome);
    assert.deepEqual(outcome(execute(old, oldPlan)), oldOutcome);
  });
}

test("TP-0864: shifting transfer moves the collision to another physical lane, not just another tick", () => {
  const early = execute(864, {A:{0:"R"},B:{3:"D"},C:{3:"R",4:"E"}});
  const late = execute(864, {A:{0:"S",2:"R"},B:{4:"H",5:"D"},C:{5:"H",6:"E"}});
  assert.deepEqual(early.problem.boats, ["B", "C"]);
  assert.deepEqual(late.problem.boats, ["B", "C"]);
  assert.notEqual(early.problem.lane, late.problem.lane);
});

test("the 24 fixed contracts TP-0841–0864 have loop-free winning witnesses", () => {
  const levelsInBatch = levels.slice(840, 864);
  assert.equal(levelsInBatch.length, 24);
  for (const level of levelsInBatch) {
    const { plan } = solve(level);
    assert.ok(plan, level.id);
    for (const hull of level.boats) {
      const stops = [hull.start, ...plan[hull.id].filter(Boolean)];
      assert.equal(new Set(stops).size, stops.length, `${level.id} ${hull.id}: unnecessary loop`);
    }
    assert.equal(simulate(level, plan).status, "won", level.id);
  }
});
