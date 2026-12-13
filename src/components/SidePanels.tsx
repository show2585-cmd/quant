"use client";
import { useEffect, useState } from "react";
import { fetchRatios, TOP_TRADER_SERIES, useMarketStats } from "@/lib/useMarket";
import { okx } from "@/lib/api";
import { Loading } from "@/components/Loading";

const short = (id: string) => id.replace("-USDT-SWAP", "");
const longPct = (r: number) => (r / (1 + r)) * 100;

function LongShortBar({ ratio }: { ratio: number }) {
  const l = Number.isFinite(ratio) ? longPct(ratio) : 50;
  return (
    <div className="ls-bar">
      <div className="ls-long" style={{ width: `${l}%` }} />
    </div>
  );
}

function Sparkline({ values, color }: { values: number[]; color: string }) {
  if (values.length < 2) return <svg className="spark" />;
  const min = Math.min(...values, 1);
  const max = Math.max(...values, 1);
  const y = (v: number) => 28 - ((v - min) / (max - min || 1)) * 26;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 100},${y(v)}`).join(" ");
  return (
    <svg className="spark" viewBox="0 0 100 30" preserveAspectRatio="none">
      <line x1="0" x2="100" y1={y(1)} y2={y(1)} stroke="#3a4252" strokeDasharray="2 2" />
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

const BOARD = ["BTC", "ETH", "SOL", "XRP", "DOGE", "BNB", "ADA", "LINK"];

/** 탑 트레이더 롱/숏: 현재 종목 카드(24시간 추이) + 주요 코인 비교 */
export function TopTraderPanel({ instId, onSelect }: { instId: string; onSelect: (id: string) => void }) {
  const [hist, setHist] = useState<Record<string, number[]> | null>(null);
  const [board, setBoard] = useState<{ coin: string; acc: number; pos: number }[]>([]);

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetchRatios(instId, "1H", 24).then((r) => {
        if (alive) setHist(Object.fromEntries(Object.entries(r).map(([k, rows]) => [k, rows.map((x) => Number(x[1]))])));
      });
    load();
    const t = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
      setHist(null);
    };
  }, [instId]);

  useEffect(() => {
    let alive = true;
    const path = (p: string, coin: string) => `/api/v5/rubik/stat/contracts/${p}?instId=${coin}-USDT-SWAP&period=5m&limit=1`;
    const load = async () => {
      const rows = [];
      for (const coin of BOARD) {
        const [acc] = await okx<[string, string]>("GET", path(TOP_TRADER_SERIES[0].path, coin)).catch(() => []);
        const [pos] = await okx<[string, string]>("GET", path(TOP_TRADER_SERIES[1].path, coin)).catch(() => []);
        rows.push({ coin, acc: Number(acc?.[1] ?? NaN), pos: Number(pos?.[1] ?? NaN) });
      }
      if (alive) setBoard(rows);
    };
    load();
    const t = setInterval(load, 120_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  return (
    <div className="side-body">
      <div className="muted small">{short(instId)} · OKX 롱/숏 비율 (1 = 균형, 막대 = 롱 비중)</div>
      {!hist && <Loading text="롱/숏 비율 불러오는 중" />}
      {hist && TOP_TRADER_SERIES.map((s) => {
        const vals = hist?.[s.key] ?? [];
        const v = vals.at(-1) ?? NaN;
        return (
          <div key={s.key} className="card">
            <div className="row between">
              <span className="small"><span className="swatch" style={{ background: s.color }} /> {s.label}</span>
              <span className={`mono ${v >= 1 ? "up" : "down"}`}>{Number.isFinite(v) ? v.toFixed(2) : "-"}</span>
            </div>
            <LongShortBar ratio={v} />
            <div className="row between tiny mono">
              <span className="up">롱 {Number.isFinite(v) ? longPct(v).toFixed(1) : "-"}%</span>
              <span className="down">숏 {Number.isFinite(v) ? (100 - longPct(v)).toFixed(1) : "-"}%</span>
            </div>
            <Sparkline values={vals} color={s.color} />
            <div className="muted tiny">최근 24시간 (1시간 단위)</div>
          </div>
        );
      })}

      <div className="section-title">주요 코인 · 탑 트레이더</div>
      <div className="board mono">
        <div className="board-row head muted tiny"><span>코인</span><span>계정</span><span>포지션</span></div>
        {board.map((b) => (
          <div key={b.coin} className={`board-row ${short(instId) === b.coin ? "sel" : ""}`} onClick={() => onSelect(`${b.coin}-USDT-SWAP`)}>
            <span>{b.coin}</span>
            <span className={b.acc >= 1 ? "up" : "down"}>{Number.isFinite(b.acc) ? b.acc.toFixed(2) : "-"}</span>
            <span className={b.pos >= 1 ? "up" : "down"}>{Number.isFinite(b.pos) ? b.pos.toFixed(2) : "-"}</span>
          </div>
        ))}
        {!board.length && <Loading text="주요 코인 불러오는 중 (몇 초 걸립니다)" />}
      </div>
      <div className="muted tiny">계정 = 롱 계정 수 / 숏 계정 수, 포지션 = 롱 포지션 규모 / 숏 포지션 규모 (상위 트레이더)</div>
    </div>
  );
}

/** 급등·급락·음수 펀딩비 순위 */
export function MarketPanel({ onSelect }: { onSelect: (id: string) => void }) {
  const { gainers, losers, negFunding } = useMarketStats();
  const pct = (v: number, d = 2) => `${v >= 0 ? "+" : ""}${v.toFixed(d)}%`;
  const section = (title: string, items: { instId: string; text: string; cls: string }[] | null, empty = "해당 종목 없음") => (
    <>
      <div className="section-title">{title}</div>
      <div className="board mono">
        {items?.map((it, i) => (
          <div key={it.instId} className="board-row two" onClick={() => onSelect(it.instId)}>
            <span><span className="muted tiny">{i + 1}</span> {short(it.instId)}</span>
            <span className={it.cls}>{it.text}</span>
          </div>
        ))}
        {!items ? <Loading /> : !items.length && <div className="muted small pad">{empty}</div>}
      </div>
    </>
  );
  return (
    <div className="side-body scroll">
      {section("급등 (24h)", gainers && gainers.map((m) => ({ instId: m.instId, text: pct(m.change), cls: "up" })))}
      {section("급락 (24h)", losers && losers.map((m) => ({ instId: m.instId, text: pct(m.change), cls: "down" })))}
      {section("음수 펀딩비", negFunding && negFunding.map((f) => ({ instId: f.instId, text: pct(f.rate * 100, 4), cls: "down" })), "지금 음수 펀딩비 종목이 없습니다")}
      <div className="muted tiny">OKX USDT 무기한 · 30초(펀딩 60초)마다 갱신 · 누르면 종목 전환</div>
    </div>
  );
}
