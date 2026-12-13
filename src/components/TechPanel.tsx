"use client";
import { useEffect, useState } from "react";
import { okx } from "@/lib/api";
import type { Bar } from "@/lib/indicators";
import { label, technicalRating, type Group, type Rating } from "@/lib/ta";
import { Loading } from "@/components/Loading";

const colorOf = (score: number) => (score > 0.1 ? "var(--up)" : score < -0.1 ? "var(--down)" : "var(--dim)");

/** -1(적극 매도) ~ 1(적극 매수) 반원 게이지 */
function Gauge({ score, size = 180 }: { score: number; size?: number }) {
  const r = size / 2 - 10;
  const cx = size / 2;
  const cy = size / 2;
  const pt = (s: number, rr = r) => {
    const a = Math.PI * (1 - (s + 1) / 2);
    return [cx + rr * Math.cos(a), cy - rr * Math.sin(a)];
  };
  const arc = (from: number, to: number) => {
    const [x1, y1] = pt(from);
    const [x2, y2] = pt(to);
    return `M${x1},${y1} A${r},${r} 0 0 1 ${x2},${y2}`;
  };
  const segs: [number, number, string][] = [
    [-1, -0.5, "#a33a37"], [-0.5, -0.1, "rgba(239,83,80,.55)"], [-0.1, 0.1, "#3a4252"],
    [0.1, 0.5, "rgba(38,166,154,.55)"], [0.5, 1, "#1f7a6f"],
  ];
  const [nx, ny] = pt(score, r - 14);
  return (
    <svg width={size} height={size / 2 + 8} viewBox={`0 0 ${size} ${size / 2 + 8}`}>
      {segs.map(([a, b, col]) => <path key={a} d={arc(a + 0.01, b - 0.01)} stroke={col} strokeWidth={8} fill="none" />)}
      <line x1={cx} y1={cy} x2={nx} y2={ny} stroke="#e6edf3" strokeWidth={2.5} strokeLinecap="round" />
      <circle cx={cx} cy={cy} r={4} fill="#e6edf3" />
    </svg>
  );
}

function Counts({ g }: { g: Group }) {
  return (
    <div className="ta-counts">
      <span className="down">매도 {g.sell}</span>
      <span className="muted">중립 {g.neutral}</span>
      <span className="up">매수 {g.buy}</span>
    </div>
  );
}

function Table({ title, g }: { title: string; g: Group }) {
  const fmt = (v: number) => (!isFinite(v) ? "-" : Math.abs(v) >= 1000 ? v.toFixed(1) : v.toFixed(2));
  return (
    <div className="card">
      <div className="row between">
        <span className="section-title">{title}</span>
        <span className="small" style={{ color: colorOf(g.score) }}>{label(g.score)}</span>
      </div>
      {g.rows.map((r) => (
        <div className="ta-row" key={r.name}>
          <span className="ta-name">{r.name}</span>
          <span className="mono">{fmt(r.value)}</span>
          <span className={r.signal > 0 ? "up" : r.signal < 0 ? "down" : "muted"}>{!isFinite(r.value) ? "-" : r.signal > 0 ? "매수" : r.signal < 0 ? "매도" : "중립"}</span>
        </div>
      ))}
    </div>
  );
}

/** frame = 차트에서 선택한 타임프레임(차트를 바꾸면 따라 바뀜) */
export function TechPanel({ instId, frame }: { instId: string; frame: string }) {
  const [rating, setRating] = useState<{ key: string; r: Rating } | null>(null);
  const [error, setError] = useState("");
  const key = `${instId}|${frame}`;

  useEffect(() => {
    let alive = true;
    const load = () =>
      okx<string[]>("GET", `/api/v5/market/candles?instId=${instId}&bar=${frame}&limit=300`)
        .then((rows) => {
          const bars: Bar[] = rows
            .map((k) => ({ time: Number(k[0]) / 1000, open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5] }))
            .reverse();
          if (alive) {
            setRating({ key, r: technicalRating(bars) });
            setError("");
          }
        })
        .catch((e) => alive && setError(String(e.message ?? e)));
    load();
    const t = setInterval(load, 30_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [instId, frame, key]);

  const r = rating?.key === key ? rating.r : null;

  return (
    <div className="side-body">
      {error && <div className="down small">{error}</div>}
      {!r ? (
        !error && <Loading text="캔들 받아서 계산 중" />
      ) : (
        <>
          <div className="card ta-summary">
            <span className="muted small">종합 · {instId.replace("-SWAP", "")} {frame}</span>
            <Gauge score={r.summary} />
            <div className="big-num" style={{ color: colorOf(r.summary) }}>{label(r.summary)}</div>
            <Counts g={{ ...r.osc, buy: r.osc.buy + r.ma.buy, sell: r.osc.sell + r.ma.sell, neutral: r.osc.neutral + r.ma.neutral }} />
          </div>
          <div className="ta-pair">
            {([["오실레이터", r.osc], ["이동평균", r.ma]] as const).map(([t, g]) => (
              <div className="card ta-summary" key={t}>
                <span className="muted small">{t}</span>
                <Gauge score={g.score} size={108} />
                <div className="small" style={{ color: colorOf(g.score), fontWeight: 600 }}>{label(g.score)}</div>
                <Counts g={g} />
              </div>
            ))}
          </div>
          <Table title="오실레이터" g={r.osc} />
          <Table title="이동평균" g={r.ma} />
          <div className="muted tiny">TradingView 기술 등급 방식을 따라 직접 계산한 값입니다. 마지막(진행 중) 봉 기준, 30초마다 갱신. 투자 판단의 근거로 쓰기엔 참고용입니다.</div>
        </>
      )}
    </div>
  );
}
