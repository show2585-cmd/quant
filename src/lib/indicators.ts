// 보조지표 계산. 입력은 오래된 봉부터 정렬된 배열입니다.
export type Bar = { time: number; open: number; high: number; low: number; close: number; volume: number };
export type Point = { time: number; value: number; color?: string };
type Out = Record<string, Point[]>;

export type IndicatorDef = {
  id: string;
  name: string;
  pane: "main" | "sub";
  params: { key: string; label: string; value: number }[];
  outputs: { key: string; color: string; kind?: "line" | "hist" }[];
  compute: (bars: Bar[], p: Record<string, number>, interval: number) => Out;
};

const NaNs = (n: number) => new Array<number>(n).fill(NaN);

export function sma(v: number[], n: number) {
  const out = NaNs(v.length);
  let sum = 0;
  let valid = 0;
  for (let i = 0; i < v.length; i++) {
    if (!isNaN(v[i])) {
      sum += v[i];
      valid++;
    }
    if (i >= n && !isNaN(v[i - n])) {
      sum -= v[i - n];
      valid--;
    }
    if (i >= n - 1 && valid === n) out[i] = sum / n;
  }
  return out;
}

export function ema(v: number[], n: number) {
  const out = NaNs(v.length);
  const k = 2 / (n + 1);
  let prev = NaN;
  let seed: number[] = [];
  for (let i = 0; i < v.length; i++) {
    if (isNaN(v[i])) continue;
    if (isNaN(prev)) {
      seed.push(v[i]);
      if (seed.length === n) {
        prev = seed.reduce((a, b) => a + b, 0) / n;
        out[i] = prev;
        seed = [];
      }
    } else {
      prev = v[i] * k + prev * (1 - k);
      out[i] = prev;
    }
  }
  return out;
}

/** Wilder 이동평균(RSI, DMI용) */
export function rma(v: number[], n: number) {
  const out = NaNs(v.length);
  let prev = NaN;
  const seed: number[] = [];
  for (let i = 0; i < v.length; i++) {
    if (isNaN(v[i])) continue;
    if (isNaN(prev)) {
      seed.push(v[i]);
      if (seed.length === n) {
        prev = seed.reduce((a, b) => a + b, 0) / n;
        out[i] = prev;
      }
    } else {
      prev = (prev * (n - 1) + v[i]) / n;
      out[i] = prev;
    }
  }
  return out;
}

const highest = (v: number[], n: number, i: number) => Math.max(...v.slice(Math.max(0, i - n + 1), i + 1));
const lowest = (v: number[], n: number, i: number) => Math.min(...v.slice(Math.max(0, i - n + 1), i + 1));

export function rsi(close: number[], n: number) {
  const up = close.map((c, i) => (i === 0 ? NaN : Math.max(c - close[i - 1], 0)));
  const dn = close.map((c, i) => (i === 0 ? NaN : Math.max(close[i - 1] - c, 0)));
  const au = rma(up, n);
  const ad = rma(dn, n);
  return au.map((u, i) => (isNaN(u) ? NaN : ad[i] === 0 ? 100 : 100 - 100 / (1 + u / ad[i])));
}

export function stochK(src: number[], hi: number[], lo: number[], n: number) {
  return src.map((c, i) => {
    if (i < n - 1 || isNaN(c)) return NaN;
    const h = highest(hi, n, i);
    const l = lowest(lo, n, i);
    return h === l ? 50 : ((c - l) / (h - l)) * 100;
  });
}

const toPoints = (bars: Bar[], v: number[]): Point[] =>
  v.flatMap((value, i) => (isNaN(value) || !isFinite(value) ? [] : [{ time: bars[i].time, value }]));

const cols = (bars: Bar[]) => ({
  o: bars.map((b) => b.open),
  h: bars.map((b) => b.high),
  l: bars.map((b) => b.low),
  c: bars.map((b) => b.close),
  v: bars.map((b) => b.volume),
});

export const INDICATORS: IndicatorDef[] = [
  {
    id: "ma",
    name: "이동평균선 (MA)",
    pane: "main",
    params: [{ key: "n", label: "기간", value: 20 }],
    outputs: [{ key: "ma", color: "#f0b90b" }],
    compute: (b, p) => ({ ma: toPoints(b, sma(cols(b).c, p.n)) }),
  },
  {
    id: "ema",
    name: "지수 이동평균선 (EMA)",
    pane: "main",
    // 두 줄(기본 50·200). 예전에 저장된 한 줄 설정(n)도 짧은 쪽으로 읽음
    params: [
      { key: "n1", label: "짧은", value: 50 },
      { key: "n2", label: "긴", value: 200 },
    ],
    outputs: [
      { key: "ema1", color: "#ab47bc" },
      { key: "ema2", color: "#42a5f5" },
    ],
    compute: (b, p) => {
      const c = cols(b).c;
      return { ema1: toPoints(b, ema(c, p.n1 ?? p.n ?? 50)), ema2: toPoints(b, ema(c, p.n2 ?? 200)) };
    },
  },
  {
    id: "bb",
    name: "볼린저 밴드 (BB)",
    pane: "main",
    params: [
      { key: "n", label: "기간", value: 20 },
      { key: "k", label: "배수", value: 2 },
    ],
    outputs: [
      { key: "mid", color: "#42a5f5" },
      { key: "up", color: "#90caf9" },
      { key: "lo", color: "#90caf9" },
    ],
    compute: (b, p) => {
      const c = cols(b).c;
      const mid = sma(c, p.n);
      const sd = c.map((_, i) => {
        if (isNaN(mid[i])) return NaN;
        const w = c.slice(i - p.n + 1, i + 1);
        return Math.sqrt(w.reduce((a, x) => a + (x - mid[i]) ** 2, 0) / p.n);
      });
      return {
        mid: toPoints(b, mid),
        up: toPoints(b, mid.map((m, i) => m + p.k * sd[i])),
        lo: toPoints(b, mid.map((m, i) => m - p.k * sd[i])),
      };
    },
  },
  {
    id: "sar",
    name: "파라볼릭 SAR",
    pane: "main",
    params: [
      { key: "step", label: "가속", value: 0.02 },
      { key: "max", label: "최대", value: 0.2 },
    ],
    outputs: [{ key: "sar", color: "#ff9800" }],
    compute: (b, p) => {
      const out = NaNs(b.length);
      if (b.length < 2) return { sar: [] };
      let long = b[1].close >= b[0].close;
      let af = p.step;
      let ep = long ? b[0].high : b[0].low;
      let sar = long ? b[0].low : b[0].high;
      for (let i = 1; i < b.length; i++) {
        sar = sar + af * (ep - sar);
        if (long) {
          sar = Math.min(sar, b[i - 1].low, i > 1 ? b[i - 2].low : b[i - 1].low);
          if (b[i].low < sar) {
            long = false;
            sar = ep;
            ep = b[i].low;
            af = p.step;
          } else if (b[i].high > ep) {
            ep = b[i].high;
            af = Math.min(af + p.step, p.max);
          }
        } else {
          sar = Math.max(sar, b[i - 1].high, i > 1 ? b[i - 2].high : b[i - 1].high);
          if (b[i].high > sar) {
            long = true;
            sar = ep;
            ep = b[i].high;
            af = p.step;
          } else if (b[i].low < ep) {
            ep = b[i].low;
            af = Math.min(af + p.step, p.max);
          }
        }
        out[i] = sar;
      }
      return { sar: toPoints(b, out) };
    },
  },
  {
    id: "ichimoku",
    name: "일목균형표 (Ichimoku)",
    pane: "main",
    params: [
      { key: "t", label: "전환", value: 9 },
      { key: "k", label: "기준", value: 26 },
      { key: "s", label: "선행", value: 52 },
    ],
    outputs: [
      { key: "tenkan", color: "#ef5350" },
      { key: "kijun", color: "#42a5f5" },
      { key: "spanA", color: "#66bb6a" },
      { key: "spanB", color: "#ec407a" },
      { key: "chikou", color: "#9e9e9e" },
    ],
    compute: (b, p, interval) => {
      const { h, l, c } = cols(b);
      const mid = (n: number) => b.map((_, i) => (i < n - 1 ? NaN : (highest(h, n, i) + lowest(l, n, i)) / 2));
      const tenkan = mid(p.t);
      const kijun = mid(p.k);
      const spanB = mid(p.s);
      const shift = p.k - 1;
      const timeAt = (i: number) => (i < b.length ? b[i].time : b[b.length - 1].time + (i - b.length + 1) * interval);
      const fwd = (v: number[]) =>
        v.flatMap((value, i) => (isNaN(value) ? [] : [{ time: timeAt(i + shift), value }]));
      return {
        tenkan: toPoints(b, tenkan),
        kijun: toPoints(b, kijun),
        spanA: fwd(tenkan.map((t, i) => (t + kijun[i]) / 2)),
        spanB: fwd(spanB),
        chikou: c.flatMap((value, i) => (i - shift < 0 ? [] : [{ time: b[i - shift].time, value }])),
      };
    },
  },
  {
    id: "vwap",
    name: "VWAP (일간)",
    pane: "main",
    params: [],
    outputs: [{ key: "vwap", color: "#26c6da" }],
    compute: (b) => {
      let day = -1;
      let pv = 0;
      let vol = 0;
      const out = b.map((x) => {
        const d = Math.floor(x.time / 86400);
        if (d !== day) {
          day = d;
          pv = 0;
          vol = 0;
        }
        pv += ((x.high + x.low + x.close) / 3) * x.volume;
        vol += x.volume;
        return vol ? pv / vol : NaN;
      });
      return { vwap: toPoints(b, out) };
    },
  },
  {
    id: "macd",
    name: "MACD",
    pane: "sub",
    params: [
      { key: "f", label: "단기", value: 12 },
      { key: "s", label: "장기", value: 26 },
      { key: "sig", label: "시그널", value: 9 },
    ],
    outputs: [
      { key: "hist", color: "#26a69a", kind: "hist" },
      { key: "macd", color: "#42a5f5" },
      { key: "signal", color: "#ff9800" },
    ],
    compute: (b, p) => {
      const c = cols(b).c;
      const f = ema(c, p.f);
      const s = ema(c, p.s);
      const macd = f.map((x, i) => x - s[i]);
      const signal = ema(macd, p.sig);
      const hist = macd.map((m, i) => m - signal[i]);
      return {
        macd: toPoints(b, macd),
        signal: toPoints(b, signal),
        hist: toPoints(b, hist).map((pt) => ({ ...pt, color: pt.value >= 0 ? "rgba(38,166,154,.6)" : "rgba(239,83,80,.6)" })),
      };
    },
  },
  {
    id: "rsi",
    name: "상대강도지수 (RSI)",
    pane: "sub",
    params: [{ key: "n", label: "기간", value: 14 }],
    outputs: [{ key: "rsi", color: "#ab47bc" }],
    compute: (b, p) => ({ rsi: toPoints(b, rsi(cols(b).c, p.n)) }),
  },
  {
    id: "kdj",
    name: "스토캐스틱 KDJ",
    pane: "sub",
    params: [
      { key: "n", label: "기간", value: 9 },
      { key: "m1", label: "K", value: 3 },
      { key: "m2", label: "D", value: 3 },
    ],
    outputs: [
      { key: "k", color: "#f0b90b" },
      { key: "d", color: "#42a5f5" },
      { key: "j", color: "#ab47bc" },
    ],
    compute: (b, p) => {
      const { h, l, c } = cols(b);
      const rsv = stochK(c, h, l, p.n);
      const k = NaNs(b.length);
      const d = NaNs(b.length);
      let pk = 50;
      let pd = 50;
      rsv.forEach((r, i) => {
        if (isNaN(r)) return;
        pk = ((p.m1 - 1) * pk + r) / p.m1;
        pd = ((p.m2 - 1) * pd + pk) / p.m2;
        k[i] = pk;
        d[i] = pd;
      });
      return { k: toPoints(b, k), d: toPoints(b, d), j: toPoints(b, k.map((x, i) => 3 * x - 2 * d[i])) };
    },
  },
  {
    id: "dmi",
    name: "방향성 지수 (DMI)",
    pane: "sub",
    params: [{ key: "n", label: "기간", value: 14 }],
    outputs: [
      { key: "pdi", color: "#26a69a" },
      { key: "mdi", color: "#ef5350" },
      { key: "adx", color: "#f0b90b" },
    ],
    compute: (b, p) => {
      const pdm = b.map((x, i) => {
        if (i === 0) return NaN;
        const up = x.high - b[i - 1].high;
        const dn = b[i - 1].low - x.low;
        return up > dn && up > 0 ? up : 0;
      });
      const mdm = b.map((x, i) => {
        if (i === 0) return NaN;
        const up = x.high - b[i - 1].high;
        const dn = b[i - 1].low - x.low;
        return dn > up && dn > 0 ? dn : 0;
      });
      const tr = b.map((x, i) =>
        i === 0 ? NaN : Math.max(x.high - x.low, Math.abs(x.high - b[i - 1].close), Math.abs(x.low - b[i - 1].close)),
      );
      const atr = rma(tr, p.n);
      const pdi = rma(pdm, p.n).map((v, i) => (100 * v) / atr[i]);
      const mdi = rma(mdm, p.n).map((v, i) => (100 * v) / atr[i]);
      const dx = pdi.map((v, i) => (v + mdi[i] === 0 ? 0 : (100 * Math.abs(v - mdi[i])) / (v + mdi[i])));
      return { pdi: toPoints(b, pdi), mdi: toPoints(b, mdi), adx: toPoints(b, rma(dx, p.n)) };
    },
  },
  {
    id: "stoch",
    name: "스토캐스틱 (Stochastic)",
    pane: "sub",
    params: [
      { key: "n", label: "%K", value: 14 },
      { key: "ks", label: "%K 평활", value: 3 },
      { key: "d", label: "%D", value: 3 },
    ],
    outputs: [
      { key: "k", color: "#42a5f5" },
      { key: "d", color: "#ff9800" },
    ],
    compute: (b, p) => {
      const { h, l, c } = cols(b);
      const k = sma(stochK(c, h, l, p.n), p.ks);
      return { k: toPoints(b, k), d: toPoints(b, sma(k, p.d)) };
    },
  },
  {
    id: "stochrsi",
    name: "스토캐스틱 RSI",
    pane: "sub",
    params: [
      { key: "r", label: "RSI", value: 14 },
      { key: "n", label: "스토캐스틱", value: 14 },
      { key: "ks", label: "K", value: 3 },
      { key: "d", label: "D", value: 3 },
    ],
    outputs: [
      { key: "k", color: "#42a5f5" },
      { key: "d", color: "#ff9800" },
    ],
    compute: (b, p) => {
      const r = rsi(cols(b).c, p.r);
      const k = sma(stochK(r, r, r, p.n), p.ks);
      return { k: toPoints(b, k), d: toPoints(b, sma(k, p.d)) };
    },
  },
];

export type ActiveIndicator = { id: string; params: Record<string, number> };
export const defaultParams = (def: IndicatorDef) => Object.fromEntries(def.params.map((p) => [p.key, p.value]));

/** 차트에 기본으로 켜 두는 지표: EMA 50·200 */
export const DEFAULT_INDICATORS: ActiveIndicator[] = [{ id: "ema", params: { n1: 50, n2: 200 } }];

/**
 * 이미 지표 목록이 저장된 브라우저(앱)에도 EMA 50·200을 한 번 켜 줍니다.
 * 다른 지표는 그대로 두고, 예전 한 줄짜리 EMA 설정은 새 설정으로 바꿉니다. 이후 사용자가 끄면 그대로 존중.
 */
export function withDefaultIndicators(saved: ActiveIndicator[]): ActiveIndicator[] {
  return [...saved.filter((x) => x.id !== "ema"), ...DEFAULT_INDICATORS];
}
