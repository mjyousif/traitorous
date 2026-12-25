const HEX = /^#[0-9a-f]{6}$/i;

/** `amount` (0 to 1) of `other` stirred into `color`, both `#rrggbb`. Any other colour is kept. */
export function mixHex(color: string, other: string, amount: number): string {
  if (!HEX.test(color) || !HEX.test(other)) return color;
  const channels = [1, 3, 5].map((i) => {
    const [a, b] = [color, other].map((c) =>
      Number.parseInt(c.slice(i, i + 2), 16),
    );
    return Math.round(a + (b - a) * amount)
      .toString(16)
      .padStart(2, '0');
  });
  return `#${channels.join('')}`;
}
