// AI 작도: 최근 봉에서 고점·저점(피벗)을 찾아 빗각(추세선)·평행 채널·수평 지지/저항을 자동으로 그립니다.
import type { Bar } from "./indicators";
import type { Pt } from "./drawings";

export type AutoKind = "trendUp" | "trendDown" | "channel" | "support" | "resistance";
export type AutoLine = { kind: AutoKind; a: Pt; b: Pt; label: string; touches: number };

type Pivot = { i: number; p: number };

const atrOf = (bars: Bar[], n = 14) => {
  let s = 0;
  let c = 0;
  for (let i = Math.max(1, bars.length - n); i < bars.length; i++) {
    const b = bars[i];
    const pc = bars[i - 1].close;
    s += Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
    c++;
  }
  return c ? s / c : 0;
};

/** 좌우 k개 봉보다 높은(낮은) 봉. 같은 값이 이어지면 첫 봉만 */
export function pivots(bars: Bar[], k: number) {
  const highs: Pivot[] = [];
  const lows: Pivot[] = [];
  for (let i = k; i < bars.length - k; i++) {
    let hi = true;
    let lo = true;
    for (let j = i - k; j <= i + k && (hi || lo); j++) {
      if (j === i) continue;
      const after = j > i;
      if (after ? bars[j].high > bars[i].high : bars[j].high >= bars[i].high) hi = false;
      if (after ? bars[j].low < bars[i].low : bars[j].low <= bars[i].low) lo = false;
    }
    if (hi) highs.push({ i, p: bars[i].high });
    if (lo) lows.push({ i, p: bars[i].low });
  }
  return { highs, lows };
}

type Cand = { a: Pivot; slope: number; touches: number; score: number; last: number };

/**
 * 두 피벗을 잇는 선 중 지금까지 깨지지 않은 것 가운데 가장 많이 닿은 선.
 * side = 1: 저점선(선 아래로 종가가 내려가지 않아야), -1: 고점선
 */
function bestLine(bars: Bar[], piv: Pivot[], side: 1 | -1, atr: number): Cand | null {
  const n = bars.length;
  const tol = atr * 0.25;
  const near = atr * 0.35;
  const recent = piv.slice(-14);
  let best: Cand | null = null;
  for (let x = 0; x < recent.length; x++) {
    for (let y = x + 1; y < recent.length; y++) {
      const a = recent[x];
      const b = recent[y];
      if (b.i - a.i < 5) continue;
      const slope = (b.p - a.p) / (b.i - a.i);
      if (Math.abs(slope) > atr * 1.5) continue; // 너무 가파른 선은 의미가 적음
      const at = (i: number) => a.p + slope * (i - a.i);
      let ok = true;
      for (let i = a.i; i < n && ok; i++) {
        // 두 점 사이에서는 꼬리도, 이후에는 종가가 선을 넘으면 깨진 선
        const v = i <= b.i ? (side > 0 ? bars[i].low : bars[i].high) : bars[i].close;
        if (side * (v - at(i)) < -tol) ok = false;
      }
      if (!ok) continue;
      const last = at(n - 1);
      if (Math.abs(last - bars[n - 1].close) > atr * 8) continue; // 현재가에서 너무 먼 선은 제외
      const touches = piv.filter((q) => q.i >= a.i && Math.abs(q.p - at(q.i)) <= near).length;
      // 많이 닿을수록, 길수록, 최근일수록 높은 점수
      const score = touches * 2 + ((n - 1 - a.i) / n) * 1.5 + (b.i / n) * 1.5;
      if (!best || score > best.score) best = { a, slope, touches, score, last };
    }
  }
  return best;
}

/** 수평 지지/저항: 비슷한 가격의 피벗을 묶어 여러 번 반응한 가격대 */
function levels(bars: Bar[], highs: Pivot[], lows: Pivot[], atr: number) {
  const all = [...highs, ...lows].sort((x, y) => x.p - y.p);
  const groups: Pivot[][] = [];
  for (const q of all) {
    const g = groups[groups.length - 1];
    if (g && q.p - g[g.length - 1].p <= atr * 0.5) g.push(q);
    else groups.push([q]);
  }
  const n = bars.length;
  const close = bars[n - 1].close;
  return groups
    .filter((g) => g.length >= 2)
    .map((g) => ({
      p: g.reduce((s, q) => s + q.p, 0) / g.length,
      first: Math.min(...g.map((q) => q.i)),
      touches: g.length,
      score: g.length + Math.max(...g.map((q) => q.i)) / n,
    }))
    .map((l) => ({ ...l, above: l.p > close }));
}

/** 최근 bars(기본 300개)를 분석해 그릴 선 목록을 돌려줍니다. */
export function analyze(allBars: Bar[], maxBars = 300): AutoLine[] {
  const bars = allBars.slice(-maxBars);
  const n = bars.length;
  if (n < 40) return [];
  const atr = atrOf(bars);
  if (!(atr > 0)) return [];
  const k = n >= 200 ? 5 : 3;
  const { highs, lows } = pivots(bars, k);
  const t = (i: number) => bars[Math.min(Math.max(i, 0), n - 1)].time;
  const out: AutoLine[] = [];

  const sup = bestLine(bars, lows, 1, atr);
  const res = bestLine(bars, highs, -1, atr);
  for (const [c, side] of [[sup, 1], [res, -1]] as const) {
    if (!c) continue;
    const at = (i: number) => c.a.p + c.slope * (i - c.a.i);
    const kind: AutoKind = c.slope >= 0 ? "trendUp" : "trendDown";
    const name = side > 0 ? (c.slope >= 0 ? "상승 빗각(지지)" : "하락 빗각(지지)") : c.slope >= 0 ? "상승 빗각(저항)" : "하락 빗각(저항)";
    out.push({ kind, a: { t: t(c.a.i), p: c.a.p }, b: { t: t(n - 1), p: c.last }, label: `${name} ${c.touches}회`, touches: c.touches });
    // 평행 채널: 같은 기울기로 반대편 가장 먼 꼬리를 지나는 선
    let off = 0;
    for (let i = c.a.i; i < n; i++) {
      const d = side > 0 ? bars[i].high - at(i) : at(i) - bars[i].low;
      if (d > off) off = d;
    }
    if (off > atr * 1.5 && off < atr * 12) {
      const o = side * off;
      out.push({ kind: "channel", a: { t: t(c.a.i), p: c.a.p + o }, b: { t: t(n - 1), p: c.last + o }, label: "평행 채널", touches: 0 });
    }
  }

  // 현재가 위아래로 가장 강한 수평선 2개씩
  const lv = levels(bars, highs, lows, atr);
  const pick = (above: boolean) =>
    lv
      .filter((l) => l.above === above)
      .sort((x, y) => y.score - x.score)
      .slice(0, 2);
  for (const l of [...pick(true), ...pick(false)]) {
    const kind: AutoKind = l.above ? "resistance" : "support";
    out.push({ kind, a: { t: t(l.first), p: l.p }, b: { t: t(n - 1), p: l.p }, label: `${l.above ? "저항" : "지지"} ${l.touches}회`, touches: l.touches });
  }
  return out;
}
