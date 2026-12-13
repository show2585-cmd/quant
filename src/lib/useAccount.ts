"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { okx } from "@/lib/api";

export type Position = {
  instId: string; posSide: "long" | "short" | "net"; pos: string; avgPx: string; markPx: string;
  liqPx: string; lever: string; upl: string; uplRatio: string; imr: string; margin: string; mgnMode: "cross" | "isolated";
};
export type Order = {
  ordId: string; instId: string; side: "buy" | "sell"; posSide: string; ordType: string;
  px: string; sz: string; accFillSz: string; cTime: string;
  avgPx?: string; state?: string; pnl?: string; fee?: string;
};
export type Balance = { totalEq: string; details: { ccy: string; eq: string; availBal: string; upl: string; frozenBal?: string }[] };

/** 포지션 방향(단방향 모드는 수량 부호로 판단) */
export const sideOf = (p: Position): "long" | "short" =>
  p.posSide === "net" ? (Number(p.pos) > 0 ? "long" : "short") : p.posSide;

/** 포지션, 미체결, 잔고를 2초마다 조회합니다. enabled=false(보기 전용)면 조회하지 않습니다. */
export function useAccount(enabled = true) {
  const [positions, setPositions] = useState<Position[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [balance, setBalance] = useState<Balance | null>(null);
  const [posMode, setPosMode] = useState<"long_short_mode" | "net_mode">("net_mode");
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const kick = useRef<() => void>(() => {});

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const tick = async () => {
      let delay = 2000;
      try {
        const [pos, ord, bal] = await Promise.all([
          okx<Position>("GET", "/api/v5/account/positions?instType=SWAP"),
          okx<Order>("GET", "/api/v5/trade/orders-pending?instType=SWAP"),
          okx<Balance>("GET", "/api/v5/account/balance"),
        ]);
        if (!alive) return;
        setPositions(pos.filter((p) => Number(p.pos) !== 0));
        setOrders(ord);
        setBalance(bal[0] ?? null);
        setError(null);
      } catch (e) {
        if (!alive) return;
        setError((e as Error).message);
        delay = 10000;
      }
      clearTimeout(timer.current); // 수동 새로고침과 겹쳐도 타이머는 하나만
      timer.current = setTimeout(tick, delay);
    };
    kick.current = tick;

    okx<{ posMode: "long_short_mode" | "net_mode" }>("GET", "/api/v5/account/config")
      .then((c) => alive && c[0] && setPosMode(c[0].posMode))
      .catch(() => {});
    tick();
    return () => {
      alive = false;
      clearTimeout(timer.current);
    };
  }, [enabled]);

  const refresh = useCallback(() => kick.current(), []);

  return { positions, orders, balance, posMode, error, refresh };
}
