"use client";
import { useEffect, useRef, useState } from "react";
import { okx, type Instrument } from "@/lib/api";
import { publicSocket } from "@/lib/okx-ws";
import type { LiqEvent } from "@/components/Chart";

type LiqDetail = { bkPx: string; sz: string; side: string; posSide: string; ts: string };
type LiqRow = { instId: string; details: LiqDetail[] };

const toEvents = (rows: LiqRow[], insts: Record<string, Instrument>): LiqEvent[] =>
  rows.flatMap((r) => {
    const inst = insts[r.instId];
    if (!inst) return [];
    return r.details.map((d) => ({
      instId: r.instId,
      ts: Number(d.ts),
      // 청산된 포지션 방향. 단방향(net) 모드면 청산 주문이 매도일 때 롱 청산입니다.
      side: (d.posSide === "long" || d.posSide === "short" ? d.posSide : d.side === "sell" ? "long" : "short") as LiqEvent["side"],
      usd: Number(d.bkPx) * Number(d.sz) * Number(inst.ctVal),
      px: Number(d.bkPx),
    }));
  });

/** OKX USDT 무기한 전체의 강제청산. 현재 종목은 최근 내역을 REST로 먼저 채웁니다. */
export function useLiquidations(instruments: Record<string, Instrument>, instId: string) {
  const [events, setEvents] = useState<LiqEvent[]>([]);
  const store = useRef(new Map<string, LiqEvent>());
  const dirty = useRef(false);
  const insts = useRef(instruments);
  useEffect(() => {
    insts.current = instruments;
  });

  const add = (list: LiqEvent[]) => {
    for (const e of list) store.current.set(`${e.instId}:${e.ts}:${e.px}:${e.usd}`, e);
    dirty.current = true;
  };

  useEffect(() => {
    const unsub = publicSocket().subscribe({ channel: "liquidation-orders", instType: "SWAP" }, (msg) =>
      add(toEvents(msg.data as LiqRow[], insts.current)),
    );
    const timer = setInterval(() => {
      if (!dirty.current) return;
      dirty.current = false;
      const all = [...store.current.values()].sort((a, b) => b.ts - a.ts).slice(0, 5000);
      store.current = new Map(all.map((e) => [`${e.instId}:${e.ts}:${e.px}:${e.usd}`, e]));
      setEvents(all);
    }, 1000);
    return () => {
      unsub();
      clearInterval(timer);
    };
  }, []);

  const ready = Object.keys(instruments).length > 0;
  useEffect(() => {
    if (!ready) return;
    const family = instId.replace(/-SWAP$/, "");
    okx<LiqRow>("GET", `/api/v5/public/liquidation-orders?instType=SWAP&instFamily=${family}&state=filled&limit=100`)
      .then((rows) => add(toEvents(rows, insts.current)))
      .catch((e) => console.warn("liquidations", e));
  }, [instId, ready]);

  return events;
}

export type Mover = { instId: string; last: number; change: number };
export type Funding = { instId: string; rate: number };

/** 급등·급락(24h)과 음수 펀딩비 랭킹. 30초/60초마다 갱신합니다. */
export function useMarketStats() {
  const [movers, setMovers] = useState<Mover[] | null>(null); // null = 불러오는 중
  const [fundings, setFundings] = useState<Funding[] | null>(null);

  useEffect(() => {
    const load = () =>
      okx<{ instId: string; last: string; open24h: string }>("GET", "/api/v5/market/tickers?instType=SWAP")
        .then((rows) =>
          setMovers(
            rows
              .filter((r) => r.instId.endsWith("-USDT-SWAP") && Number(r.open24h) > 0)
              .map((r) => ({ instId: r.instId, last: +r.last, change: (+r.last / +r.open24h - 1) * 100 }))
              // 데모 환경에는 시가가 비정상인 종목이 있어 ±1000% 초과는 제외
              .filter((m) => Math.abs(m.change) <= 1000),
          ),
        )
        .catch(() => {});
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const load = () =>
      okx<{ instId: string; fundingRate: string }>("GET", "/api/v5/public/funding-rate?instId=ANY")
        .then((rows) =>
          setFundings(rows.filter((r) => r.instId.endsWith("-USDT-SWAP")).map((r) => ({ instId: r.instId, rate: +r.fundingRate }))),
        )
        .catch(() => {});
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, []);

  const byChange = [...(movers ?? [])].sort((a, b) => b.change - a.change);
  return {
    gainers: movers && byChange.slice(0, 10),
    losers: movers && byChange.slice(-10).reverse(),
    negFunding: fundings && fundings.filter((f) => f.rate < 0).sort((a, b) => a.rate - b.rate).slice(0, 10),
  };
}

/** 현재 종목의 펀딩비와 다음 정산 시각 */
export function useFunding(instId: string) {
  const [f, setF] = useState<{ rate: number; time: number } | null>(null);
  useEffect(() => {
    const unsub = publicSocket().subscribe({ channel: "funding-rate", instId }, (m) =>
      setF({ rate: Number(m.data[0].fundingRate), time: Number(m.data[0].fundingTime) }),
    );
    return () => {
      unsub();
      setF(null);
    };
  }, [instId]);
  return f;
}

const RUBIK = "/api/v5/rubik/stat/contracts";
export const TOP_TRADER_SERIES = [
  { key: "topAcc", path: "long-short-account-ratio-contract-top-trader", label: "탑 트레이더(계정)", color: "#f0b90b" },
  { key: "topPos", path: "long-short-position-ratio-contract-top-trader", label: "탑 트레이더(포지션)", color: "#42a5f5" },
  { key: "all", path: "long-short-account-ratio-contract", label: "전체 계정", color: "#9aa4b2" },
] as const;
export type RatioRow = [string, string]; // [ts, 롱/숏 비율]

/** 롱/숏 비율 추이(오래된 것부터). 서버가 60초 캐시합니다. */
export async function fetchRatios(instId: string, period: string, limit: number) {
  const out: Record<string, RatioRow[]> = {};
  for (const s of TOP_TRADER_SERIES) {
    out[s.key] = (await okx<RatioRow>("GET", `${RUBIK}/${s.path}?instId=${instId}&period=${period}&limit=${limit}`).catch(() => [])).reverse();
  }
  return out;
}

export type EconEvent = { title: string; country: string; ts: number; impact: "High" | "Medium" | "Low" | "Holiday"; forecast: string; previous: string };

const NO_EVENTS: EconEvent[] = [];

/** ForexFactory 이번 주 경제 일정(30분마다 갱신) */
export function useCalendar() {
  const [events, setEvents] = useState<EconEvent[] | null>(null); // null = 아직 한 번도 못 받음
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const load = () =>
      fetch("/api/calendar")
        .then((r) => r.json())
        .then((rows) => {
          if (!Array.isArray(rows)) throw new Error(rows.error ?? "일정을 불러오지 못했습니다");
          setEvents(
            rows
              .map((e: { title: string; country: string; date: string; impact: EconEvent["impact"]; forecast: string; previous: string }) => ({
                title: e.title,
                country: e.country,
                ts: Date.parse(e.date),
                impact: e.impact,
                forecast: e.forecast,
                previous: e.previous,
              }))
              .sort((a: EconEvent, b: EconEvent) => a.ts - b.ts),
          );
          setError(null);
        })
        .then(() => (timer = setTimeout(load, 30 * 60_000)))
        .catch((e) => {
          setError(e.message);
          timer = setTimeout(load, 5 * 60_000 + 5000);
        });
    let timer: ReturnType<typeof setTimeout> | undefined;
    load();
    return () => clearTimeout(timer);
  }, []);
  return { events: events ?? NO_EVENTS, loading: events === null && !error, error };
}
