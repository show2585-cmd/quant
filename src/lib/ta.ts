// 기술적 분석 종합 판정(TradingView "Technical Ratings" 방식을 따라 만든 근사치).
// 각 지표를 매수(1) / 중립(0) / 매도(-1)로 판정하고 평균을 내서 게이지 값으로 씁니다.
import { ema, rma, rsi, sma, stochK, type Bar } from "./indicators";

export type Signal = 1 | 0 | -1;
export type Row = { name: string; value: number; signal: Signal };
export type Group = { rows: Row[]; buy: number; neutral: number; sell: number; score: number };
export type Rating = { osc: Group; ma: Group; summary: number };

const last = (v: number[], back = 0) => v[v.length - 1 - back];
const sig = (buy: boolean, sell: boolean): Signal => (buy ? 1 : sell ? -1 : 0);

function wma(v: number[], n: number) {
  const out = new Array<number>(v.length).fill(NaN);
  const den = (n * (n + 1)) / 2;
  for (let i = n - 1; i < v.length; i++) {
    let s = 0;
    for (let j = 0; j < n; j++) s += v[i - j] * (n - j);
    out[i] = s / den;
  }
  return out;
}

function group(rows: Row[]): Group {
  const valid = rows.filter((r) => isFinite(r.value));
  const buy = valid.filter((r) => r.signal === 1).length;
  const sell = valid.filter((r) => r.signal === -1).length;
  return { rows, buy, sell, neutral: valid.length - buy - sell, score: valid.length ? (buy - sell) / valid.length : 0 };
}

/** -1 ~ 1 점수를 TradingView와 같은 5단계 문구로 바꿉니다. */
export function label(score: number) {
  if (score > 0.5) return "적극 매수";
  if (score > 0.1) return "매수";
  if (score < -0.5) return "적극 매도";
  if (score < -0.1) return "매도";
  return "중립";
}

export function technicalRating(bars: Bar[]): Rating {
  const c = bars.map((b) => b.close);
  const h = bars.map((b) => b.high);
  const l = bars.map((b) => b.low);
  const v = bars.map((b) => b.volume);
  const price = last(c);

  // ── 오실레이터 11종 ──
  const r = rsi(c, 14);

  const k = sma(stochK(c, h, l, 14), 3);
  const d = sma(k, 3);

  const tp = bars.map((b) => (b.high + b.low + b.close) / 3);
  const tpMa = sma(tp, 20);
  const cci = tp.map((x, i) => {
    if (i < 19) return NaN;
    let dev = 0;
    for (let j = i - 19; j <= i; j++) dev += Math.abs(tp[j] - tpMa[i]);
    return dev ? (x - tpMa[i]) / (0.015 * (dev / 20)) : 0;
  });

  const tr = bars.map((b, i) => (i === 0 ? b.high - b.low : Math.max(b.high - b.low, Math.abs(b.high - c[i - 1]), Math.abs(b.low - c[i - 1]))));
  const up = bars.map((b, i) => (i === 0 ? 0 : b.high - h[i - 1]));
  const dn = bars.map((b, i) => (i === 0 ? 0 : l[i - 1] - b.low));
  const atr = rma(tr, 14);
  const pdi = rma(up.map((u, i) => (u > dn[i] && u > 0 ? u : 0)), 14).map((x, i) => (100 * x) / atr[i]);
  const mdi = rma(dn.map((x, i) => (x > up[i] && x > 0 ? x : 0)), 14).map((x, i) => (100 * x) / atr[i]);
  const adx = rma(pdi.map((p, i) => (p + mdi[i] ? (100 * Math.abs(p - mdi[i])) / (p + mdi[i]) : 0)), 14);

  const hl2 = bars.map((b) => (b.high + b.low) / 2);
  const s5 = sma(hl2, 5);
  const s34 = sma(hl2, 34);
  const ao = s5.map((x, i) => x - s34[i]);

  const mom = c.map((x, i) => (i < 10 ? NaN : x - c[i - 10]));

  const e26 = ema(c, 26);
  const macd = ema(c, 12).map((x, i) => x - e26[i]);
  const macdSig = ema(macd, 9);

  const r14 = rsi(c, 14);
  const srK = sma(stochK(r14, r14, r14, 14), 3);
  const srD = sma(srK, 3);

  const wr = c.map((x, i) => {
    if (i < 13) return NaN;
    const hh = Math.max(...h.slice(i - 13, i + 1));
    const ll = Math.min(...l.slice(i - 13, i + 1));
    return hh === ll ? -50 : ((hh - x) / (hh - ll)) * -100;
  });

  const e13 = ema(c, 13);
  const bbp = bars.map((b, i) => b.high - e13[i] + (b.low - e13[i]));

  const bp = bars.map((b, i) => (i === 0 ? NaN : b.close - Math.min(b.low, c[i - 1])));
  const trU = bars.map((b, i) => (i === 0 ? NaN : Math.max(b.high, c[i - 1]) - Math.min(b.low, c[i - 1])));
  const avg = (n: number) => {
    const a = sma(bp, n).map((x) => x * n);
    const t = sma(trU, n).map((x) => x * n);
    return a.map((x, i) => x / t[i]);
  };
  const a7 = avg(7), a14 = avg(14), a28 = avg(28);
  const uo = a7.map((x, i) => (100 * (4 * x + 2 * a14[i] + a28[i])) / 7);

  const osc = group([
    { name: "RSI (14)", value: last(r), signal: sig(last(r) < 30 && last(r) > last(r, 1), last(r) > 70 && last(r) < last(r, 1)) },
    { name: "Stochastic %K (14, 3, 3)", value: last(k), signal: sig(last(k) < 20 && last(d) < 20 && last(k) > last(d), last(k) > 80 && last(d) > 80 && last(k) < last(d)) },
    { name: "CCI (20)", value: last(cci), signal: sig(last(cci) < -100 && last(cci) > last(cci, 1), last(cci) > 100 && last(cci) < last(cci, 1)) },
    { name: "ADX (14)", value: last(adx), signal: sig(last(adx) > 20 && last(pdi, 1) < last(mdi, 1) && last(pdi) > last(mdi), last(adx) > 20 && last(pdi, 1) > last(mdi, 1) && last(pdi) < last(mdi)) },
    { name: "Awesome Oscillator", value: last(ao), signal: sig((last(ao) > 0 && last(ao, 1) < 0) || (last(ao) > 0 && last(ao, 1) < last(ao, 2) && last(ao) > last(ao, 1)), (last(ao) < 0 && last(ao, 1) > 0) || (last(ao) < 0 && last(ao, 1) > last(ao, 2) && last(ao) < last(ao, 1))) },
    { name: "Momentum (10)", value: last(mom), signal: sig(last(mom) > last(mom, 1), last(mom) < last(mom, 1)) },
    { name: "MACD (12, 26)", value: last(macd), signal: sig(last(macd) > last(macdSig), last(macd) < last(macdSig)) },
    { name: "Stoch RSI (3, 3, 14, 14)", value: last(srK), signal: sig(last(srK) < 20 && last(srD) < 20 && last(srK) > last(srD), last(srK) > 80 && last(srD) > 80 && last(srK) < last(srD)) },
    { name: "Williams %R (14)", value: last(wr), signal: sig(last(wr) < -80 && last(wr) > last(wr, 1), last(wr) > -20 && last(wr) < last(wr, 1)) },
    { name: "Bull Bear Power", value: last(bbp), signal: sig(last(bbp) > 0 && last(bbp) > last(bbp, 1), last(bbp) < 0 && last(bbp) < last(bbp, 1)) },
    { name: "Ultimate Oscillator (7, 14, 28)", value: last(uo), signal: sig(last(uo) > 70, last(uo) < 30) },
  ]);

  // ── 이동평균 15종: 가격이 평균선 위면 매수, 아래면 매도 ──
  const maRow = (name: string, val: number): Row => ({ name, value: val, signal: sig(val < price, val > price) });
  const mid = (n: number, i: number) => (Math.max(...h.slice(i - n + 1, i + 1)) + Math.min(...l.slice(i - n + 1, i + 1))) / 2;
  const kijun = c.length >= 26 ? mid(26, c.length - 1) : NaN;
  const vwma = (() => {
    if (c.length < 20) return NaN;
    let pv = 0, vv = 0;
    for (let i = c.length - 20; i < c.length; i++) { pv += c[i] * v[i]; vv += v[i]; }
    return vv ? pv / vv : NaN;
  })();
  const w9 = wma(c, 9);
  const hma = wma(wma(c, 4).map((x, i) => 2 * x - w9[i]), 3);

  const ma = group([
    ...[10, 20, 30, 50, 100, 200].flatMap((n) => [maRow(`EMA (${n})`, last(ema(c, n))), maRow(`SMA (${n})`, last(sma(c, n)))]),
    maRow("Ichimoku 기준선 (9, 26, 52, 26)", kijun),
    maRow("VWMA (20)", vwma),
    maRow("Hull MA (9)", last(hma)),
  ]);

  return { osc, ma, summary: (osc.score + ma.score) / 2 };
}
