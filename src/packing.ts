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
