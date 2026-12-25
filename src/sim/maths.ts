export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothstep = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const easeOut = (t: number): number => 1 - (1 - clamp(t, 0, 1)) ** 3;
/** Fraction to move towards a target this step, independent of frame rate. */
export const approach = (dt: number, seconds: number): number =>
  seconds <= 0 ? 1 : 1 - Math.exp(-dt / seconds);
