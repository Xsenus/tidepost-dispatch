// A 72-symbol alphabet safe inside both recipe strings and the batch format.
// Three digits cover all coordinates (00..99 twice) and 36 dictionary slots.
export const digits = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.+=/:,!?";
const radix = digits.length;

export function coordinates(x: number, y: number, name: number) {
  const value = (100 * x + y) * 36 + name;
  return digits[Math.floor(value / radix ** 2)] + digits[Math.floor(value / radix) % radix] + digits[value % radix];
}

export function location(data: string, i: number) {
  const value = (digits.indexOf(data[i]) * radix + digits.indexOf(data[i + 1])) * radix + digits.indexOf(data[i + 2]);
  return { x: Math.floor(value / 3600), y: Math.floor(value / 36) % 100, name: value % 36 };
}

// 72 symbols = 24 mask codes × 3 durations. Zero means the local
// all-open mask, 23 escapes to a second symbol with the original mask.
export function passageCode(length: number, mask: number, period: number) {
  if (!Number.isInteger(length) || length < 1 || length > 3 || !Number.isInteger(mask) ||
      mask < 1 || mask >= 1 << period || ![3,4,5,6].includes(period)) throw Error("Bad passage");
  const short = mask === (1 << period) - 1 ? 0 : Math.min(23, mask);
  return digits[3 * short + length - 1] + (short === 23 ? digits[mask] : "");
}

export function passageAt(data: string, offset: number, period: number) {
  const packed = digits.indexOf(data[offset]);
  const short = Math.floor(packed / 3);
  const long = short === 23;
  const mask = long ? digits.indexOf(data[offset + 1]) : short || (1 << period) - 1;
  return { length: packed % 3 + 1, mask, next: offset + (long ? 2 : 1) };
}
