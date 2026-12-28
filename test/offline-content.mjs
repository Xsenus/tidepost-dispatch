// Shared entry for the source vs. bundled comparison. Include the campaign
// so the production text dictionary is actually emitted.
export { levels, study, chapter } from "../src/levels.ts";
export { bearings, watches } from "../src/unison.ts";
export { lessons } from "../src/training.ts";
export { commissions } from "../src/commissions.ts";
export { rescues } from "../src/rescues.ts";
export { beacons } from "../src/beacons.ts";
export { shifts } from "../src/shift.ts";
export { expeditions } from "../src/expeditions.ts";
export { storms } from "../src/storm.ts";
export { returns } from "../src/return-trip.ts";

export const punctuation = [
  "Смена   в   ёлочной гавани. Два  слова!\nЕщё строка?",
  "Ёжик в порту «Почта» — такт 3. Луга → Маяк.",
  { "Ключ не меняется": "Поле ~ с разделителем" },
  "Не менять код рейса TP-0001.",
];
