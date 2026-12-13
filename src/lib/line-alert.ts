// AI 작도 선 터치 판정(순수 함수). 화면의 훅(useLineAlerts)이 실시간 가격마다 부릅니다.
import type { AutoLine } from "./autodraw";

/** 터치로 볼 거리: 가격의 0.05% (BTC 5만 달러면 약 25달러) */
export const TOUCH_PCT = 0.0005;
/** 같은 선은 이 시간 동안 다시 알리지 않음 */
export const COOLDOWN_MS = 30 * 60_000;

/** 시각 t(초)에서의 선 가격. 추세선·채널은 두 점을 이은 직선을 연장, 수평선은 그대로 */
export function lineValueAt(l: AutoLine, t: number) {
  if (l.a.t === l.b.t) return l.b.p;
  return l.a.p + ((l.b.p - l.a.p) * (t - l.a.t)) / (l.b.t - l.a.t);
}

/** 직전 가격 → 지금 가격 사이에 선을 건넜거나, 지금 가격이 선에서 tol 안이면 터치 */
export function touched(prev: number | null, cur: number, v: number, tol: number) {
  if (Math.abs(cur - v) <= tol) return true;
  return prev !== null && (prev - v) * (cur - v) < 0;
}

/** 다시 계산해도 같은 선이면 같은 키(시작점 기준) */
export const lineKey = (l: AutoLine) => `${l.kind}:${l.a.t}:${l.a.p.toFixed(2)}`;

/** 이번 가격에서 알려야 할 선들. last = 선 키별 마지막 알림 시각(ms), 알린 선은 여기에 기록합니다. */
export function checkLines(lines: AutoLine[], prev: number | null, cur: number, nowMs: number, last: Map<string, number>) {
  const tol = cur * TOUCH_PCT;
  const hits: { line: AutoLine; value: number }[] = [];
  for (const l of lines) {
    const v = lineValueAt(l, nowMs / 1000);
    if (!touched(prev, cur, v, tol)) continue;
    const key = lineKey(l);
    if (nowMs - (last.get(key) ?? -Infinity) < COOLDOWN_MS) continue;
    last.set(key, nowMs);
    hits.push({ line: l, value: v });
  }
  return hits;
}
