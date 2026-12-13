// 주문 계산(순수 함수). React/네트워크와 분리해서 테스트할 수 있게 둡니다.
import { floorTo, roundTo } from "./num";

export type Side = "long" | "short";
export type Dist = "equal" | "far" | "near";
export type PosMode = "long_short_mode" | "net_mode";
export type MgnMode = "cross" | "isolated";
export type Level = { mode: "pct" | "price"; value: string };
export type InstSpec = { instId: string; tickSz: string; lotSz: string; minSz: string; ctVal: string };

export const coinToContracts = (coin: number, inst: InstSpec) => floorTo(coin / Number(inst.ctVal), inst.lotSz);
export const contractsToCoin = (contracts: number, inst: InstSpec) => contracts * Number(inst.ctVal);

/** TP/SL을 가격으로 변환. %는 진입가 기준이며 롱/숏에 따라 방향이 바뀝니다. */
export function tpslPrices(side: Side, entry: number, tp: Level, sl: Level, tickSz: string) {
  const conv = (lv: Level, dir: 1 | -1) => {
    const v = Number(lv.value);
    if (!lv.value || !(v > 0)) return undefined;
    return lv.mode === "price" ? lv.value : roundTo(entry * (1 + (dir * v) / 100), tickSz);
  };
  return side === "long" ? { tp: conv(tp, 1), sl: conv(sl, -1) } : { tp: conv(tp, -1), sl: conv(sl, 1) };
}

function attach(t: { tp?: string; sl?: string }) {
  if (!t.tp && !t.sl) return undefined;
  return [
    {
      ...(t.tp && { tpTriggerPx: t.tp, tpOrdPx: "-1" }),
      ...(t.sl && { slTriggerPx: t.sl, slOrdPx: "-1" }),
    },
  ];
}

type Common = { instId: string; ordType: "limit" | "market"; px?: string; sz: string; mgnMode: MgnMode; posMode: PosMode };

export function openOrder(o: Common & { side: Side; tpsl?: { tp?: string; sl?: string } }) {
  const algo = o.tpsl && attach(o.tpsl);
  return {
    instId: o.instId,
    tdMode: o.mgnMode,
    side: o.side === "long" ? "buy" : "sell",
    ordType: o.ordType,
    sz: o.sz,
    ...(o.ordType === "limit" && { px: o.px }),
    ...(o.posMode === "long_short_mode" && { posSide: o.side }),
    ...(algo && { attachAlgoOrds: algo }),
  };
}

/** side = 닫을 포지션의 방향 */
export function closeOrder(o: Common & { side: Side }) {
  return {
    instId: o.instId,
    tdMode: o.mgnMode,
    side: o.side === "long" ? "sell" : "buy",
    ordType: o.ordType,
    sz: o.sz,
    ...(o.ordType === "limit" && { px: o.px }),
    ...(o.posMode === "long_short_mode" ? { posSide: o.side } : { reduceOnly: true }),
  };
}

export type GridInput = {
  base: number; // 기준가(현재가)
  side: Side; // 롱이면 기준가 아래로, 숏이면 위로 깔림
  nearPct: number;
  farPct: number;
  count: number;
  totalContracts: number;
  priceDist: Dist; // far = 먼 쪽 촘촘, near = 가까운 쪽 촘촘
  sizeDist: Dist; // far = 먼 쪽 크게, near = 가까운 쪽 크게
  inst: InstSpec;
};

/** 스케일오더 그리드: 가격과 수량(계약)을 계산합니다. 최소 수량 미만인 주문은 빠집니다. */
export function gridOrders(g: GridInput): { px: string; sz: string }[] {
  const n = Math.max(1, Math.floor(g.count));
  const dir = g.side === "long" ? -1 : 1;
  const lot = Number(g.inst.lotSz);
  const totalUnits = Math.floor(g.totalContracts / lot + 1e-9);

  const ts = Array.from({ length: n }, (_, i) => (n === 1 ? 0 : i / (n - 1)));
  const prices = ts.map((t) => {
    const k = g.priceDist === "far" ? 1 - (1 - t) ** 2 : g.priceDist === "near" ? t * t : t;
    const pct = g.nearPct + (g.farPct - g.nearPct) * k;
    return roundTo(g.base * (1 + (dir * pct) / 100), g.inst.tickSz);
  });
  const weights = ts.map((t) => (g.sizeDist === "far" ? 1 + t : g.sizeDist === "near" ? 2 - t : 1));
  const wsum = weights.reduce((a, b) => a + b, 0);

  // 정수 lot 단위로 나누고, 남는 lot은 소수점이 큰 순서대로 배분
  const exact = weights.map((w) => (totalUnits * w) / wsum);
  const units = exact.map(Math.floor);
  let rest = totalUnits - units.reduce((a, b) => a + b, 0);
  exact
    .map((e, i) => [e - Math.floor(e), i] as const)
    .sort((a, b) => b[0] - a[0])
    .forEach(([, i]) => {
      if (rest > 0) {
        units[i]++;
        rest--;
      }
    });

  // 같은 가격(틱이 큰 경우)은 합치기
  const merged = new Map<string, number>();
  prices.forEach((p, i) => merged.set(p, (merged.get(p) ?? 0) + units[i]));

  const minUnits = Math.ceil(Number(g.inst.minSz) / lot - 1e-9);
  return [...merged]
    .filter(([, u]) => u >= minUnits && u > 0)
    .map(([px, u]) => ({ px, sz: floorTo(u * lot, g.inst.lotSz) }));
}
