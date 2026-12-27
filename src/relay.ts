import type { Frame, Level, Plan, Run } from "./core.ts";
import { canSail, departures } from "./planning.ts";
import { boatName } from "./levels.ts";
import type { Cell } from "./orders.ts";

// Work backwards once per destination. At intermediate ports an earlier
// arrival can always wait. At an exact goal only the signal itself counts.
const cutoffs = new WeakMap<Level, Map<string, number>[]>();
function latest(level: Level, index: number) {
  const cache = cutoffs.get(level) ?? [];
  if (cache[index]) return cache[index];
  const { goal, due } = level.boats[index];
  const times = new Map([[goal, due]]);
  for (let tick = due - 1; tick >= 0; tick--) {
    for (const lane of level.lanes) {
      const { a, b, length } = lane;
      const next = times.has(a) ? a : b;
      const origin = next === a ? b : a;
      const limit = times.get(next);
      if (limit === undefined || times.has(origin) || tick + length > limit ||
          (level.exact && next === goal && tick + length !== due)) continue;
      if (canSail(lane, level.period, tick)) times.set(origin, tick);
    }
  }
  cache[index] = times;
  cutoffs.set(level, cache);
  return times;
}

// Arrival, the earliest plausible departure, and the actual pickup order are
// distinct. Inspect only accepted frames, never a command beyond a block.
export function relays(level: Level, plan: Plan, run: Run) {
  const { frames, problem } = run;
  const last = frames.at(-1)!;
  return level.boats.flatMap(({ id, from, start }, i) => {
    if (!from) return [];
    const source = level.boats.findIndex(b => b.id === from);
    const arrival = last.hulls[source].arrived;
    const ready = arrival === null ? null : arrival + 1;
    const pickup = last.hulls[i].eta ? plan[id].findIndex(Boolean) : null;
    const rejected = problem?.code === "transfer" &&
      problem.boats.includes(id) && problem.boats.includes(from);
    let window: number | undefined;
    if (ready !== null && pickup === null && !rejected) {
      const limits = latest(level, i);
      window = frames.find(f => f.tick >= ready &&
        [...departures(level, plan, f, id)].some(([port, eta]) => eta <= (limits.get(port) ?? -1)))?.tick;
    }
    const target = rejected ? { boat: id, tick: problem.tick }
      : pickup !== null ? { boat: id, tick: pickup }
      : window !== undefined ? { boat: id, tick: window }
      : undefined;
    const port = level.ports.find(p => p.id === start)!.name;
    return [{ id, from, i, source, port, ready, pickup, rejected, target }];
  });
}

type Relay = ReturnType<typeof relays>[number];

export function relayState(row: Relay, frame: Frame, editing: boolean) {
  const { source, i, ready, rejected, pickup, target } = row;
  const receiver = frame.hulls[i];
  if (editing && rejected) return ["error", "Рано · такт " + target!.tick];
  if (receiver.arrived !== null) return ["done", "Вручено · " + receiver.arrived];
  if (receiver.eta) return ["aboard", "Забрали · " + pickup];
  const arrived = frame.hulls[source].arrived;
  if (editing && target && ready !== null)
    return [arrived !== null && frame.tick >= ready ? "ready" : "landing",
      "С " + ready + " · " + (pickup === null ? "окно " : "выход ") + target.tick];
  if (arrived !== null && frame.tick > arrived) return ["ready", "Можно забрать"];
  if (arrived !== null) return ["landing", "Выдача с " + (arrived + 1)];
  return ["waiting", editing && ready !== null ? "Выдача с " + ready : "Ждём " + row.from];
}

export function mountRelays(root: HTMLElement, choose: (cell: Cell) => void) {
  let previous: Run | undefined;
  let tickets: ReturnType<typeof relays> = [];
  const buttons: HTMLButtonElement[] = [];
  return (level: Level, draft: Plan, full: Run, frame: Frame, editing: boolean) => {
    if (previous !== full) {
      previous = full;
      tickets = relays(level, draft, full);
      root.hidden = !tickets.length;
      while (buttons.length > tickets.length) buttons.pop()!.remove();
      while (buttons.length < tickets.length) {
        const index = buttons.length;
        const button = document.createElement("button");
        button.append(document.createElement("b"), document.createElement("span"));
        button.onclick = () => {
          const target = tickets[index].target;
          if (!button.disabled && target) choose(target);
        };
        buttons.push(button);
        root.append(button);
      }
      for (const [n, { from, id, port }] of tickets.entries())
        buttons[n].firstElementChild!.textContent = from + " → " + id + " · " + port;
    }
    for (const [n, row] of tickets.entries()) {
      const b = buttons[n];
      const [state, label] = relayState(row, frame, editing);
      const enabled = editing && row.target !== undefined;
      const title = boatName(row.from) + " → " + boatName(row.id) + ", " + row.port + ". " + label +
        (enabled ? ". К приказу · " + boatName(row.id) + " · такт " + row.target!.tick : "");
      if (b.dataset.relay === state && b.title === title) continue;
      b.dataset.relay = state;
      b.disabled = !enabled;
      b.lastElementChild!.textContent = label;
      b.title = title;
      b.setAttribute("aria-label", b.title);
    }
  };
}
