export const decimals = (step: string) => (step.split(".")[1] || "").length;

/** step 단위로 반올림 */
export function roundTo(value: number, step: string) {
  const s = Number(step);
  return (Math.round(value / s) * s).toFixed(decimals(step));
}

/** step 단위로 내림 (수량은 항상 내림) */
export function floorTo(value: number, step: string) {
  const s = Number(step);
  return (Math.floor(value / s + 1e-9) * s).toFixed(decimals(step));
}
