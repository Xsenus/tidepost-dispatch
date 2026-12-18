import { test } from "node:test";
import assert from "node:assert/strict";
import { empty, simulate } from "../src/core.ts";
import { solve } from "../src/solver.ts";
import { levels } from "../src/levels.ts";

// Fixed causal examples, with hull arrival frames when they are part of the distinction.
// prettier-ignore
export const cases = [
  [985,{"A":{"0":"H","1":"D"},"B":{"0":"H","1":"E"}},"won",3,[3,2]],
  [985,{"A":{"0":"H","2":"K","3":"D"},"B":{"0":"H","1":"E"}},"won",4,[4,2]],
  [985,{"A":{"0":"H","1":"D"},"B":{"0":"H","1":"D"}},"collision",1],
  [985,{"A":{"0":"H","1":"D"},"B":{"0":"H","1":"J","2":"E"}},"won",3,[3,3]],
  [985,{"A":{"0":"H","2":"K","3":"D"},"B":{"0":"H","1":"J","2":"E"}},"won",4,[4,3]],
  [986,{"A":{"0":"K","1":"E","2":"D"}},"won",3],
  [986,{"A":{"2":"E","4":"D"}},"won",5],
  [986,{"A":{"0":"K","3":"D"}},"won",6],
  [986,{"A":{"0":"K","2":"D"}},"phase",2],
  [987,{"A":{"0":"D"},"B":{"1":"J","3":"E"}},"won",4,[3,4]],
  [987,{"A":{"1":"D"},"B":{"1":"J","3":"E"}},"won",4,[4,4]],
  [987,{"A":{"0":"D"},"B":{"0":"J","3":"E"}},"phase",0],
  [987,{"A":{"1":"D"},"B":{"2":"J","3":"E"}},"phase",2],
  [987,{"A":{"0":"D"},"B":{"1":"J","2":"E"}},"moving",2],
  [988,{"A":{"0":"H"},"B":{"3":"S","4":"D"},"C":{"2":"K","4":"E"}},"won",5,[2,5,5]],
  [988,{"A":{"0":"H"},"B":{"3":"K","5":"D"},"C":{"2":"E"}},"won",6,[2,6,4]],
  [988,{"A":{"0":"H"},"B":{"3":"K","5":"D"},"C":{"2":"K","4":"E"}},"collision",3],
  [988,{"A":{"0":"H"},"B":{"2":"K","5":"D"},"C":{"2":"E"}},"transfer",2],
  [989,{"A":{"0":"H"},"B":{"1":"H"},"C":{"1":"E"}},"won",3,[3,3,3]],
  [989,{"A":{"0":"H"},"B":{"1":"H"},"C":{"3":"K","4":"E"}},"won",5,[3,3,5]],
  [989,{"A":{"0":"H"},"B":{"1":"H"},"C":{"3":"E"}},"phase",3],
  [990,{"A":{"0":"H","2":"D"}},"won",4],
  [990,{"A":{"1":"H","2":"D"}},"won",4],
  [990,{"A":{"0":"S","3":"D"}},"won",6],
  [990,{"A":{"0":"S","1":"D"}},"phase",1],
  [991,{"A":{"0":"H"},"B":{"1":"K","2":"E"},"C":{"0":"K","2":"D"}},"won",3,[2,3,3]],
  [991,{"A":{"0":"K","1":"H"},"B":{"1":"K","2":"E"},"C":{"0":"D"}},"won",3,[3,3,2]],
  [991,{"A":{"0":"K","1":"H"},"B":{"1":"K","2":"E"},"C":{"0":"K","2":"D"}},"collision",1],
  [992,{"A":{"2":"D"},"B":{"0":"D"}},"won",4,[4,2]],
  [992,{"A":{"1":"K","2":"D"},"B":{"0":"D"}},"won",4,[4,2]],
  [992,{"A":{"1":"D"},"B":{"0":"D"}},"collision",1],
  [993,{"A":{"0":"H"},"B":{"0":"H","2":"E"},"C":{"2":"D"}},"won",4,[2,4,3]],
  [993,{"A":{"0":"H"},"B":{"0":"S","1":"E"},"C":{"2":"D"}},"won",3,[2,3,3]],
  [993,{"A":{"0":"H"},"B":{"0":"H","2":"E"},"C":{"1":"D"}},"phase",1],
  [994,{"A":{"0":"H"},"B":{"2":"K"}},"won",4,[2,4]],
  [994,{"A":{"1":"H"},"B":{"0":"R","3":"K"}},"won",4,[3,4]],
  [994,{"A":{"0":"R","2":"H"},"B":{"0":"R","3":"K"}},"won",4,[3,4]],
  [994,{"A":{"1":"H"},"B":{"0":"K"}},"collision",1],
  [994,{"A":{"1":"H"},"B":{"2":"K"}},"collision",2],
  [995,{"A":{"0":"H"},"B":{"3":"K","4":"D"},"C":{"2":"K"}},"won",5,[2,5,3]],
  [995,{"A":{"0":"H"},"B":{"3":"K","4":"D"},"C":{"1":"S","2":"K"}},"won",5,[2,5,4]],
  [995,{"A":{"0":"H"},"B":{"3":"D"},"C":{"2":"K"}},"won",5,[2,5,3]],
  [995,{"A":{"0":"H"},"B":{"2":"K","4":"D"},"C":{"2":"K"}},"transfer",2],
  [996,{"A":{"0":"H","2":"E"}},"won",4],
  [996,{"A":{"1":"H"}},"phase",1],
  [996,{"A":{"2":"H","3":"K","4":"E"}},"won",6],
  [996,{"A":{"2":"H","3":"E"}},"phase",3],
  [997,{"A":{"0":"H","2":"D"},"B":{"0":"J","2":"D"}},"won",5,[5,3]],
  [997,{"A":{"0":"H","2":"D"},"B":{"0":"J","1":"K","3":"D"}},"won",5,[5,5]],
  [997,{"A":{"0":"H","2":"D"},"B":{"0":"J","1":"D"}},"phase",1],
  [998,{"A":{"0":"H"},"B":{"2":"D"},"C":{"2":"K"}},"won",4,[1,4,4]],
  [998,{"A":{"1":"H"},"B":{"3":"J","4":"D"},"C":{"2":"K"}},"won",5,[2,5,4]],
  [998,{"A":{"1":"H"},"B":{"2":"D"},"C":{"2":"K"}},"transfer",2],
  [998,{"A":{"1":"H"},"B":{"3":"D"},"C":{"2":"K"}},"phase",3],
  [999,{"A":{"0":"E"},"B":{"3":"D"},"C":{"2":"H"}},"won",5,[2,5,4]],
  [999,{"A":{"0":"H","1":"E"},"B":{"4":"J","5":"D"},"C":{"3":"H"}},"won",7,[3,7,5]],
  [999,{"A":{"0":"H","1":"E"},"B":{"4":"J","5":"D"},"C":{"1":"S","2":"H"}},"won",7,[3,7,4]],
  [999,{"A":{"0":"H","1":"E"},"B":{"4":"J","5":"D"},"C":{"2":"H"}},"collision",2],
  [999,{"A":{"0":"H","1":"E"},"B":{"3":"D"},"C":{"3":"H"}},"transfer",3],
  [1000,{"A":{"0":"H"},"B":{"3":"K","6":"D"},"C":{"3":"E"}},"won",7,[2,7,5]],
  [1000,{"A":{"0":"H"},"B":{"3":"S","5":"D"},"C":{"3":"K","6":"E"}},"won",7,[2,6,7]],
  [1000,{"A":{"0":"J","1":"H"},"B":{"4":"S","5":"D"},"C":{"3":"E"}},"won",6,[3,6,5]],
  [1000,{"A":{"0":"H"},"B":{"3":"K","6":"D"},"C":{"3":"K","6":"E"}},"collision",3],
  [1000,{"A":{"0":"J","1":"H"},"B":{"3":"K","6":"D"},"C":{"3":"E"}},"transfer",3],
  [1000,{"A":{"0":"J","1":"H"},"B":{"4":"S","5":"D"},"C":{"3":"S","4":"E"}},"won",6,[3,6,6]],
];

function replay(n, orders) {
  const level = levels[n - 1];
  assert.equal(level.id, `TP-${String(n).padStart(4, "0")}`);
  const plan = empty(level);
  for (const [boat, row] of Object.entries(orders)) {
    for (const tick of Object.keys(row))
      assert.ok(Number(tick) < level.horizon, `${n} ${boat}: visible tick ${tick}`);
    Object.assign(plan[boat], row);
  }
  return simulate(level, plan);
}

const outcome = (r) => r.status === "won"
  ? ["won", r.frames.at(-1).tick]
  : [r.problem?.code, r.problem?.tick];

for (const [n, plan, code, tick, arrivals] of cases) {
  test(`TP-${n}: ${JSON.stringify(plan)} → ${code}:${tick}`, () => {
    const result = replay(n, plan);
    assert.deepEqual(outcome(result), [code,tick]);
    if (arrivals) assert.deepEqual(result.frames.at(-1).hulls.map((hull) => hull.arrived), arrivals);
  });
}

// prettier-ignore
const comparisons = [
  [987,778,{"A":{"0":"D"},"B":{"1":"J","2":"E"}},{"A":{"0":"D"},"B":{"1":"S","2":"E"}},["moving",2],["won",3],"В новом каталоге второй рейс ещё в длинной полосе в 2, в старом уже можно продолжить."],
  [990,970,{"A":{"0":"H","2":"D"}},{"A":{"0":"H","2":"D"}},["won",4],["phase",0],"Первый ранний выход к Шлюзу теперь законен и даёт быстрый финиш."],
  [992,625,{"A":{"1":"D"},"B":{"0":"D"}},{"A":{"0":"D"},"B":{"1":"D"}},["collision",1],["won",2],"Соседний старт второй лодки уже не работает, когда общая полоса длится два такта."],
  [996,913,{"A":{"2":"H","3":"K","4":"E"}},{"A":{"2":"H"}},["won",6],["phase",2],"Поздний первый подход к Шлюзу теперь доступен, но требует другого последнего берега."],
];
for (const [next, prior, incomingPlan, priorPlan, incoming, previous, distinction] of comparisons) {
  test(`TP-${next} / TP-${prior}: ${distinction}`, () => {
    assert.deepEqual(outcome(replay(next, incomingPlan)), incoming);
    assert.deepEqual(outcome(replay(prior, priorPlan)), previous);
  });
}

test("fixed contracts TP-0985–1000 have loop-free canonical winning plans", () => {
  const newLevels = levels.slice(984, 1000);
  assert.equal(newLevels.length, 16);
  for (const level of newLevels) {
    const { plan } = solve(level);
    assert.ok(plan, level.id);
    for (const boat of level.boats) {
      const stops = [boat.start, ...plan[boat.id].filter(Boolean)];
      assert.equal(new Set(stops).size, stops.length, `${level.id} ${boat.id}: unnecessary loop`);
    }
    assert.equal(simulate(level, plan).status, "won", level.id);
  }
});
