// 자동매매 전략 계산(순수 함수). 실시간 엔진과 백테스트가 같은 함수를 씁니다.
//
// 4시간봉 양방향 추세매매 (숏은 모두 거꾸로)
//  신호 "breakout"(기본):
//   ① 직전에 끝난 일봉 종가 > 일봉 EMA50
//   ② 4H EMA20 > EMA50 > EMA200 (정배열)
//   ③ 4H 종가 > 직전 20봉 최고가 (돌파)
//   ④ ADX(14) > 25 그리고 거래량 > 직전 20봉 평균 × 1.3
//  신호 "supertrend": 슈퍼트렌드(ATR14 × 3)가 상승으로 바뀌고 종가 > EMA200
//  진입: 신호 봉 마감 직후 시장가
//  손절: 진입가 - slAtr × ATR (거래소 조건부 주문)
//  추적 손절(샹들리에): 진입 후 최고가 - trailAtr × ATR, 4H 봉이 끝날 때마다 올리기만 함. 목표가 없음
//  수량: min(손절 시 손실 = riskUsdt, 증거금 ≤ budget)
import { type InstSpec, type MgnMode, type Side } from "./orders";
import { floorTo, roundTo } from "./num";
import { ema, rma, type Bar } from "./indicators";

export const FRAME = "4H";
export const FRAME_SEC = 4 * 3600;
export type Direction = "long" | "short" | "both";
export type SignalKind = "breakout" | "supertrend";

export type BotConfig = {
  instId: string;
  direction: Direction; // 롱만 / 숏만 / 양방향
  signal: SignalKind;
  slAtr: number; // 초기 손절: 진입가 ∓ slAtr×ATR
  trailAtr: number; // 추적 손절: 진입 후 최고(최저)가 ∓ trailAtr×ATR
  riskUsdt: number; // 1회 최대 손실(손절 시)
  budget: number; // 최대 투입 증거금(USDT)
  maxDailyLoss: number; // 하루 실현 손실이 이 이상이면 그날 정지 (0 = 없음)
  eventBlackout: boolean; // 미국 주요 지표 1시간 전~30분 후 진입 금지
  mgnMode: MgnMode;
};

// 기본값: BTC·ETH·SOL·XRP·DOGE 2023~2026 4H 백테스트에서 매년 플러스였던 설정
export const DEFAULT_BOT_CONFIG: BotConfig = {
  instId: "BTC-USDT-SWAP",
  direction: "both",
  signal: "breakout",
  slAtr: 2,
  trailAtr: 3,
  riskUsdt: 20,
  budget: 200,
  maxDailyLoss: 60,
  eventBlackout: true,
  mgnMode: "cross",
};

export function validateConfig(c: BotConfig): string | null {
  if (!c.instId.endsWith("-SWAP")) return "무기한 선물(SWAP)만 지원합니다";
  if (!(c.budget > 0)) return "최대 투입 증거금을 입력하세요";
  if (!(c.riskUsdt > 0)) return "1회 최대 손실을 입력하세요";
  if (!(c.slAtr > 0)) return "손절 ATR은 0보다 커야 합니다";
  if (!(c.trailAtr > 0)) return "추적 손절 ATR은 0보다 커야 합니다";
  if (!(c.maxDailyLoss >= 0)) return "일일 손실 한도는 0 이상입니다";
  return null;
}

export const dirOf = (side: Side) => (side === "long" ? 1 : -1);

// ───────────────────────── 지표 ─────────────────────────

export type Ind = {
  close: number[];
  e20: number[];
  e50: number[];
  e200: number[];
  atr: number[];
  adx: number[];
  hi20: number[]; // 직전 20봉(현재 봉 제외) 최고가
  lo20: number[];
  vol20: number[]; // 직전 20봉 평균 거래량
  dailyUp: (boolean | null)[]; // 직전에 끝난 일봉 종가 > 일봉 EMA50
  stDir: number[]; // 슈퍼트렌드 방향 +1/-1
};

const trueRange = (b: Bar[]) =>
  b.map((x, i) => (i ? Math.max(x.high - x.low, Math.abs(x.high - b[i - 1].close), Math.abs(x.low - b[i - 1].close)) : x.high - x.low));

function adxOf(b: Bar[], n = 14) {
  const pdm = [0];
  const mdm = [0];
  for (let i = 1; i < b.length; i++) {
    const up = b[i].high - b[i - 1].high;
    const dn = b[i - 1].low - b[i].low;
    pdm.push(up > dn && up > 0 ? up : 0);
    mdm.push(dn > up && dn > 0 ? dn : 0);
  }
  const tr = rma(trueRange(b), n);
  const p = rma(pdm, n);
  const m = rma(mdm, n);
  const dx = tr.map((t, i) => {
    const s = p[i] + m[i];
    return t > 0 && s > 0 ? (100 * Math.abs(p[i] - m[i])) / s : NaN;
  });
  return rma(dx, n);
}

/** 4H 봉(오래된 순, 마감된 봉만)으로 지표를 한 번에 계산합니다. 일봉은 UTC 날짜로 묶어 만듭니다. */
export function indicators(bars: Bar[]): Ind {
  const close = bars.map((b) => b.close);
  const atr = rma(trueRange(bars), 14);
  const n = bars.length;
  const hi20: number[] = new Array(n).fill(NaN);
  const lo20: number[] = new Array(n).fill(NaN);
  const vol20: number[] = new Array(n).fill(NaN);
  for (let i = 20; i < n; i++) {
    let hi = -Infinity;
    let lo = Infinity;
    let v = 0;
    for (let j = i - 20; j < i; j++) {
      hi = Math.max(hi, bars[j].high);
      lo = Math.min(lo, bars[j].low);
      v += bars[j].volume;
    }
    hi20[i] = hi;
    lo20[i] = lo;
    vol20[i] = v / 20;
  }
  // 일봉: 날짜별 마지막 4H 종가
  const dayOf = (t: number) => Math.floor(t / 86400);
  const days: { d: number; close: number }[] = [];
  for (const b of bars) {
    const last = days[days.length - 1];
    if (last && last.d === dayOf(b.time)) last.close = b.close;
    else days.push({ d: dayOf(b.time), close: b.close });
  }
  const dEma = ema(days.map((d) => d.close), 50);
  const dayIdx = new Map(days.map((d, k) => [d.d, k]));
  const dailyUp = bars.map((b) => {
    const k = dayIdx.get(dayOf(b.time))! - 1; // 오늘은 아직 안 끝났으므로 전날
    return k >= 0 && !isNaN(dEma[k]) ? days[k].close > dEma[k] : null;
  });
  // 슈퍼트렌드
  const stDir: number[] = new Array(n).fill(1);
  let up = 0;
  let dn = 0;
  for (let i = 1; i < n; i++) {
    stDir[i] = stDir[i - 1];
    if (isNaN(atr[i])) continue;
    const m = (bars[i].high + bars[i].low) / 2;
    const bu = m - 3 * atr[i];
    const bd = m + 3 * atr[i];
    up = close[i - 1] > up ? Math.max(bu, up) : bu;
    dn = close[i - 1] < dn ? Math.min(bd, dn) : bd;
    if (close[i] > dn) stDir[i] = 1;
    else if (close[i] < up) stDir[i] = -1;
  }
  return { close, e20: ema(close, 20), e50: ema(close, 50), e200: ema(close, 200), atr, adx: adxOf(bars), hi20, lo20, vol20, dailyUp, stDir };
}

// ───────────────────────── 신호 ─────────────────────────

export type Check = { label: string; long: boolean; short: boolean };
export type SignalInfo = {
  barTime: number; // 판단한 4H 봉 시작 시각(초)
  close: number;
  atr: number;
  side: Side | null; // 진입할 방향
  ok: boolean;
  reason: string;
  checks: Check[];
};

const SIDE_KO: Record<Side, string> = { long: "롱", short: "숏" };

/** k번째 봉 마감 기준 신호 */
export function signalAt(bars: Bar[], ind: Ind, k: number, c: BotConfig): SignalInfo {
  const base = { barTime: bars[k]?.time ?? 0, close: ind.close[k], atr: ind.atr[k] };
  if (k < 21 || isNaN(ind.e200[k]) || isNaN(ind.atr[k]) || (c.signal === "breakout" && (ind.dailyUp[k] === null || isNaN(ind.adx[k])))) {
    return { ...base, side: null, ok: false, reason: "봉 데이터 부족", checks: [] };
  }
  const x = ind.close[k];
  let checks: Check[];
  if (c.signal === "breakout") {
    const strong = ind.adx[k] > 25 && bars[k].volume > ind.vol20[k] * 1.3;
    checks = [
      { label: "① 일봉 EMA50 위 / 아래", long: ind.dailyUp[k] === true, short: ind.dailyUp[k] === false },
      { label: "② 4H EMA 정배열 / 역배열", long: ind.e20[k] > ind.e50[k] && ind.e50[k] > ind.e200[k], short: ind.e20[k] < ind.e50[k] && ind.e50[k] < ind.e200[k] },
      { label: "③ 20봉 최고가 돌파 / 최저가 이탈", long: x > ind.hi20[k], short: x < ind.lo20[k] },
      { label: `④ ADX ${ind.adx[k].toFixed(0)}>25 · 거래량 ${(bars[k].volume / ind.vol20[k]).toFixed(1)}배>1.3`, long: strong, short: strong },
    ];
  } else {
    const flip = ind.stDir[k] !== ind.stDir[k - 1];
    checks = [
      { label: "슈퍼트렌드 상승 / 하락 전환", long: flip && ind.stDir[k] > 0, short: flip && ind.stDir[k] < 0 },
      { label: "EMA200 위 / 아래", long: x > ind.e200[k], short: x < ind.e200[k] },
    ];
  }
  const want = (s: Side) => checks.every((ch) => ch[s]);
  const side: Side | null = want("long") ? "long" : want("short") ? "short" : null;
  if (!side) {
    const count = (s: Side) => checks.filter((ch) => ch[s]).length;
    const best: Side = count("long") >= count("short") ? "long" : "short";
    return { ...base, side: null, ok: false, reason: `신호 없음 (${SIDE_KO[best]} 조건 ${count(best)}/${checks.length})`, checks };
  }
  if ((side === "long" && c.direction === "short") || (side === "short" && c.direction === "long")) {
    return { ...base, side: null, ok: false, reason: `${SIDE_KO[side]} 신호지만 ${c.direction === "long" ? "롱" : "숏"}만 거래`, checks };
  }
  return { ...base, side, ok: true, reason: `${SIDE_KO[side]} 진입 신호`, checks };
}

export const evaluate = (bars: Bar[], c: BotConfig) => signalAt(bars, indicators(bars), bars.length - 1, c);

// ───────────────────────── 수량·손절 ─────────────────────────

export type Plan = { side: Side; sz: string; coin: number; sl: string; maxLoss: number; margin: number };

export const stopPrice = (from: number, atr: number, mult: number, side: Side, tickSz: string) => roundTo(from - dirOf(side) * mult * atr, tickSz);

/** 손절 시 손실 ≤ riskUsdt, 증거금 ≤ budget 안에서 가장 큰 수량(계약 단위로 내림) */
export function plan(price: number, atr: number, lever: number, inst: InstSpec, c: BotConfig, side: Side): Plan | null {
  const dist = c.slAtr * atr;
  if (!(dist > 0) || !(price > 0)) return null;
  const coin = Math.min(c.riskUsdt / dist, (c.budget * lever) / price);
  const sz = floorTo(coin / Number(inst.ctVal), inst.lotSz);
  if (!(Number(sz) >= Number(inst.minSz))) return null;
  const real = Number(sz) * Number(inst.ctVal);
  return { side, sz, coin: real, sl: stopPrice(price, atr, c.slAtr, side, inst.tickSz), maxLoss: real * dist, margin: (real * price) / lever };
}

/** 샹들리에 추적 손절: 기존 손절보다 유리할 때만 바꿈 */
export function trailStop(cur: number, extreme: number, atr: number, c: BotConfig, side: Side) {
  const cand = extreme - dirOf(side) * c.trailAtr * atr;
  return side === "long" ? Math.max(cur, cand) : Math.min(cur, cand);
}

/** 경제 일정(밀리초) 기준 1시간 전 ~ 30분 후 */
export function inBlackout(now: number, eventTs: number[]) {
  return eventTs.some((t) => now >= t - 60 * 60_000 && now <= t + 30 * 60_000);
}

// ───────────────────────── 엔진 상태(서버·화면 공용 타입) ─────────────────────────

export type Phase = "off" | "waiting" | "holding" | "paused";
export type LogLine = { t: number; level: "info" | "trade" | "warn" | "error"; msg: string };
export type Cycle = {
  id: string;
  side: Side;
  startedAt: number;
  entryBar: number; // 진입한 4H 봉 시작 시각(초)
  atr: number; // 진입 신호 봉의 ATR
  entry?: number; // 체결 평단
  extreme?: number; // 진입 후 최고가(숏: 최저가)
  stop?: string;
  slAlgoId?: string;
  maxLoss: number;
  margin: number;
  hadPos: boolean;
};
export type BotState = {
  enabled: boolean;
  config: BotConfig;
  phase: Phase;
  lastBar: number; // 마지막으로 판단한 4H 봉 시작 시각(초). 이보다 새 봉이 끝나야 진입 판단
  cycle: Cycle | null;
  signal: (SignalInfo & { at: number }) | null;
  position: { side: Side; pos: number; avg: number; upl: number; coin: number } | null;
  daily: { day: string; pnl: number };
  stats: { cycles: number; wins: number; pnl: number };
  log: LogLine[];
};

// ───────────────────────── 백테스트 ─────────────────────────

export type Trade = { side: Side; entryTime: number; exitTime: number; entry: number; exit: number; coin: number; pnl: number; bars: number };
export type BacktestResult = {
  trades: Trade[];
  pnl: number;
  winRate: number;
  maxDrawdown: number;
  holdReturn: number; // 같은 기간 단순 보유 수익률(%)
  from: number;
  to: number;
};

const TAKER = 0.0005;

/**
 * 4H 봉 단위 시뮬레이션. 신호 봉 다음 봉 시가에 시장가 진입,
 * 봉마다 손절 터치를 먼저 보고(갭이면 시가 체결), 살아남으면 추적 손절을 갱신합니다.
 * from(초)을 주면 그 이후에 진입한 거래만 셉니다(앞부분은 지표 준비용).
 */
export function backtest(bars: Bar[], inst: InstSpec, lever: number, c: BotConfig, from = 0): BacktestResult {
  const ind = indicators(bars);
  const trades: Trade[] = [];
  type Pos = { side: Side; d: number; entry: number; coin: number; stop: number; ext: number; t: number; i: number };
  let pos: Pos | null = null;
  const close = (p: Pos, i: number, px: number) => {
    trades.push({
      side: p.side,
      entryTime: p.t,
      exitTime: bars[i].time,
      entry: p.entry,
      exit: px,
      coin: p.coin,
      pnl: p.d * (px - p.entry) * p.coin - (px + p.entry) * p.coin * TAKER,
      bars: i - p.i,
    });
  };
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    if (pos) {
      const p: Pos = pos;
      if (p.d > 0 ? b.low <= p.stop : b.high >= p.stop) {
        close(p, i, p.d > 0 ? Math.min(p.stop, b.open) : Math.max(p.stop, b.open));
        pos = null;
      } else {
        p.ext = p.d > 0 ? Math.max(p.ext, b.high) : Math.min(p.ext, b.low);
        p.stop = trailStop(p.stop, p.ext, ind.atr[i], c, p.side);
        continue;
      }
    }
    if (b.time < from) continue;
    const sig = signalAt(bars, ind, i - 1, c);
    if (!sig.ok || !sig.side) continue;
    const pl = plan(b.open, sig.atr, lever, inst, c, sig.side);
    if (!pl) continue;
    const d = dirOf(sig.side);
    const p: Pos = { side: sig.side, d, entry: b.open, coin: pl.coin, stop: Number(pl.sl), ext: d > 0 ? b.high : b.low, t: b.time, i };
    if (d > 0 ? b.low <= p.stop : b.high >= p.stop) close(p, i, p.stop); // 진입한 봉에서 바로 손절
    else pos = p;
  }
  if (pos) close(pos, bars.length - 1, bars[bars.length - 1].close); // 기간 끝에 남은 포지션은 마지막 종가로 정리
  let peak = 0;
  let eq = 0;
  let mdd = 0;
  for (const t of trades) {
    eq += t.pnl;
    peak = Math.max(peak, eq);
    mdd = Math.max(mdd, peak - eq);
  }
  const startIdx = Math.max(0, bars.findIndex((b) => b.time >= from));
  const first = bars[startIdx]?.open ?? 0;
  const last = bars.at(-1)?.close ?? 0;
  return {
    trades,
    pnl: eq,
    winRate: trades.length ? trades.filter((t) => t.pnl > 0).length / trades.length : 0,
    maxDrawdown: mdd,
    holdReturn: first ? (last / first - 1) * 100 : 0,
    from: bars[startIdx]?.time ?? 0,
    to: bars.at(-1)?.time ?? 0,
  };
}
