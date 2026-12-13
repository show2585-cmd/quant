"use client";
import { useEffect, useMemo, useState } from "react";
import { publicSocket } from "@/lib/okx-ws";
import type { Instrument } from "@/lib/api";
import type { LiqEvent } from "@/components/Chart";

type Settings = { whaleMin: number; liqMin: number; liqScope: "inst" | "all" };
type Whale = { id: string; px: number; usd: number; side: "buy" | "sell"; ts: number };

const usd = (v: number) => (v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `$${Math.round(v / 1e3)}K` : `$${Math.round(v)}`);
const ago = (ts: number, now: number) => {
  const s = Math.max(0, Math.floor((now - ts) / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h`;
};

function Ratio({ a, b }: { a: number; b: number }) {
  const t = a + b || 1;
  return (
    <div className="ratio">
      <div className="ratio-bar"><div style={{ width: `${(a / t) * 100}%` }} /></div>
      <div className="row between small"><span className="up">{((a / t) * 100).toFixed(1)}%</span><span className="down">{((b / t) * 100).toFixed(1)}%</span></div>
    </div>
  );
}

export default function WhalePanel<S extends Settings>(props: {
  instId: string;
  inst?: Instrument;
  liqs: LiqEvent[];
  settings: S;
  setSettings: (fn: (s: S) => S) => void;
  onSelect: (instId: string) => void;
}) {
  const { instId, inst, liqs, settings } = props;
  const [whales, setWhales] = useState<Whale[]>([]);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // 고래 체결: OKX 현재 종목 체결 중 기준 금액 이상
  const ctVal = Number(inst?.ctVal ?? 0);
  const min = settings.whaleMin;
  useEffect(() => {
    if (!ctVal) return;
    const unsub = publicSocket().subscribe({ channel: "trades", instId }, (msg) => {
      const big = (msg.data as { tradeId: string; px: string; sz: string; side: "buy" | "sell"; ts: string }[])
        .map((t) => ({ id: t.tradeId, px: +t.px, usd: +t.px * +t.sz * ctVal, side: t.side, ts: +t.ts }))
        .filter((t) => t.usd >= min);
      if (big.length) setWhales((prev) => [...big, ...prev].slice(0, 100));
    });
    return () => {
      unsub();
      setWhales([]);
    };
  }, [instId, ctVal, min]);

  const liqList = useMemo(
    () => liqs.filter((l) => (settings.liqScope === "all" || l.instId === instId) && l.usd >= settings.liqMin).slice(0, 100),
    [liqs, settings.liqScope, settings.liqMin, instId],
  );
  const sum = <T,>(list: T[], f: (x: T) => number) => list.reduce((a, x) => a + f(x), 0);
  const setNum = (key: "whaleMin" | "liqMin") => (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = Number(e.target.value.replace(/[^0-9]/g, ""));
    props.setSettings((s) => ({ ...s, [key]: v }));
  };

  return (
    <div className="side-body whales">
      <section className="whale-sec">
        <div className="row between section-title">
          <span>고래 체결</span>
          <label className="muted small">≥ $<input className="mini" value={settings.whaleMin} onChange={setNum("whaleMin")} /></label>
        </div>
        <div className="scroll mono">
          {whales.map((w) => (
            <div key={w.id} className={`w-row ${w.side === "buy" ? "bg-up" : "bg-down"}`}>
              <span className={w.side === "buy" ? "up" : "down"}>{w.px}</span>
              <span className={w.usd >= 1e6 ? "big" : ""}>{usd(w.usd)}</span>
              <span className="muted">{ago(w.ts, now)}</span>
            </div>
          ))}
          {!whales.length && <div className="muted small pad">기준 금액 이상 체결을 기다리는 중…</div>}
        </div>
        <Ratio a={sum(whales.filter((w) => w.side === "buy"), (w) => w.usd)} b={sum(whales.filter((w) => w.side === "sell"), (w) => w.usd)} />
      </section>

      <section className="whale-sec">
        <div className="row between section-title">
          <span>고래 청산</span>
          <span className="row">
            <select className="mini-select" value={settings.liqScope} onChange={(e) => props.setSettings((s) => ({ ...s, liqScope: e.target.value as Settings["liqScope"] }))}>
              <option value="inst">현재 종목</option>
              <option value="all">전체</option>
            </select>
            <label className="muted small">≥ $<input className="mini" value={settings.liqMin} onChange={setNum("liqMin")} /></label>
          </span>
        </div>
        <div className="scroll mono">
          {liqList.map((l, i) => (
            <div key={`${l.instId}${l.ts}${i}`} className={`w-row liq ${l.side === "long" ? "bg-down" : "bg-up"}`}>
              <span className={`tag ${l.side}`}>{l.side.toUpperCase()}</span>
              {settings.liqScope === "all" && (
                <span className="link" onClick={() => props.onSelect(l.instId)}>{l.instId.split("-")[0]}</span>
              )}
              <span>{l.px}</span>
              <span className={l.usd >= 1e6 ? "big" : ""}>{usd(l.usd)}</span>
              <span className="muted">{ago(l.ts, now)}</span>
            </div>
          ))}
          {!liqList.length && <div className="muted small pad">청산 데이터를 기다리는 중…</div>}
        </div>
        <Ratio a={sum(liqList.filter((l) => l.side === "long"), (l) => l.usd)} b={sum(liqList.filter((l) => l.side === "short"), (l) => l.usd)} />
        <div className="muted small">왼쪽 = 롱 청산, 오른쪽 = 숏 청산</div>
      </section>
    </div>
  );
}
