"use client";
import { useCallback, useEffect, useState } from "react";
import { useConfirm } from "@/components/Confirm";
import { Loading } from "@/components/Loading";
import { Check, TriangleAlert } from "lucide-react";
import type { BacktestResult, BotConfig, BotState, Direction, SignalKind } from "@/lib/bot-logic";

type Status = BotState & { demo: boolean };
const DIR_KO: Record<Direction, string> = { long: "롱만", short: "숏만", both: "롱·숏 양방향" };
const SIGNAL_KO: Record<SignalKind, string> = { breakout: "돌파 (일봉 필터·정배열·ADX·거래량)", supertrend: "슈퍼트렌드 전환 + EMA200" };
const SIDE_KO = { long: "롱", short: "숏" } as const;
const PHASE: Record<BotState["phase"], { text: string; cls: string }> = {
  off: { text: "꺼짐", cls: "muted" },
  waiting: { text: "신호 대기", cls: "accent" },
  holding: { text: "포지션 보유", cls: "up" },
  paused: { text: "일일 손실 정지", cls: "down" },
};

async function api(body?: object): Promise<Status & { error?: string }> {
  const r = await fetch("/api/bot", {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", "x-local-app": "1" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? r.statusText);
  return j;
}

const n2 = (v: number) => (isFinite(v) ? v.toFixed(2) : "-");
const time = (t: number) => new Date(t).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

export function BotPanel({ instId }: { instId: string }) {
  const confirm = useConfirm();
  const [st, setSt] = useState<Status | null>(null);
  const [cfg, setCfg] = useState<BotConfig | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [bt, setBt] = useState<{ days: number; source: "live" | "demo"; running: boolean; res?: BacktestResult & { lever: number }; err?: string }>({ days: 365, source: "live", running: false });

  const refresh = useCallback(async () => {
    try {
      const s = await api();
      setSt(s);
      setCfg((c) => c ?? s.config);
      setErr("");
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(refresh, 0);
    const t = setInterval(refresh, 3000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [refresh]);

  if (!st || !cfg) return <div className="side-body">{err ? <div className="down small">{err}</div> : <Loading />}</div>;
  const running = st.enabled;
  const set = <K extends keyof BotConfig>(k: K, v: BotConfig[K]) => setCfg({ ...cfg, [k]: v });
  const num = (k: keyof BotConfig, step = "any") => (
    <input type="number" step={step} disabled={running} value={cfg[k] as number} onChange={(e) => set(k, Number(e.target.value) as never)} />
  );

  const act = async (body: object) => {
    setBusy(true);
    try {
      const s = await api(body);
      setSt(s);
      setErr("");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const toggle = async () => {
    if (running) {
      const ok = await confirm("자동매매 정지", ["보유 포지션과 거래소 손절 주문은 그대로 둡니다.", "정지 후에는 추적 손절을 더 이상 올리지 않습니다."], { force: true });
      if (ok) await act({ action: "stop" });
      return;
    }
    const ok = await confirm(
      `자동매매 시작 · ${st.demo ? "데모" : "⚠ 실계좌"}`,
      [
        `${cfg.instId.replace("-SWAP", "")} ${DIR_KO[cfg.direction]} · 4H ${SIGNAL_KO[cfg.signal]}`,
        `손절 ${cfg.slAtr}×ATR · 추적 손절 ${cfg.trailAtr}×ATR · 시장가 진입`,
        `1회 최대 손실 ${cfg.riskUsdt} USDT · 최대 증거금 ${cfg.budget} USDT`,
        `일일 손실 한도 ${cfg.maxDailyLoss || "없음"} · 지표 회피 ${cfg.eventBlackout ? "켜짐" : "꺼짐"}`,
        "4시간봉이 마감될 때마다 판단합니다(다음 마감부터). 서버가 켜져 있으면 브라우저를 닫아도 계속 실행됩니다.",
      ],
      { force: true },
    );
    if (ok) await act({ action: "start", config: cfg });
  };

  const runBacktest = async () => {
    setBt((b) => ({ ...b, running: true, err: undefined }));
    try {
      const r = await fetch("/api/bot", {
        method: "POST",
        headers: { "content-type": "application/json", "x-local-app": "1" },
        body: JSON.stringify({ action: "backtest", config: cfg, days: bt.days, source: bt.source }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setBt((b) => ({ ...b, running: false, res: { ...j.result, lever: j.lever } }));
    } catch (e) {
      setBt((b) => ({ ...b, running: false, err: (e as Error).message }));
    }
  };

  const sig = st.signal;
  const cy = st.cycle;
  const pos = st.position;
  const ph = PHASE[st.phase];

  return (
    <div className="side-body bot">
      {/* 상태 + 시작/정지 */}
      <div className={`card bot-head ${running ? "on" : ""}`}>
        <div className="row between">
          <span>
            <span className={`bot-dot ${running ? "on" : ""}`} /> <b className={ph.cls}>{ph.text}</b>
          </span>
          <span className={`tiny ${st.demo ? "muted" : "down"}`}>{st.demo ? "데모 계좌" : <><TriangleAlert size={12} /> 실계좌</>}</span>
        </div>
        <button className={running ? "sell" : "buy"} disabled={busy} onClick={toggle}>
          {running ? "자동매매 정지" : "자동매매 시작"}
        </button>
        {err && <div className="down small">{err}</div>}
      </div>

      {/* 현재 신호 */}
      {running && (
        <div className="card">
          <div className="row between">
            <span className="section-title">신호 · {st.config.instId.replace("-SWAP", "")} 4H</span>
            {sig && <span className="tiny muted">{time(sig.barTime * 1000 + 4 * 3600_000)} 마감 봉</span>}
          </div>
          {sig ? (
            <>
              {sig.checks.length > 0 && (
                <div className="bot-checks">
                  <div className="kv tiny muted"><span>조건</span><span>롱 · 숏</span></div>
                  {sig.checks.map((ch) => (
                    <div key={ch.label} className="kv small">
                      <span className="muted">{ch.label}</span>
                      <span><b className={ch.long ? "up" : "dim"}>{ch.long ? <Check size={12} /> : "·"}</b> <b className={ch.short ? "down" : "dim"}>{ch.short ? <Check size={12} /> : "·"}</b></span>
                    </div>
                  ))}
                </div>
              )}
              <div className="kv"><span className="muted">ATR(14)</span><span className="mono">{n2(sig.atr)}</span></div>
              <div className={`small ${sig.side === "long" ? "up" : sig.side === "short" ? "down" : "muted"}`}>{sig.reason}</div>
              <div className="tiny muted">다음 판단: {time(sig.barTime * 1000 + 8 * 3600_000)} (4H 마감)</div>
            </>
          ) : (
            <div className="muted small">첫 신호 확인 중…</div>
          )}
        </div>
      )}

      {/* 진행 중 사이클 */}
      {cy && (
        <div className="card">
          <span className="section-title">진행 중 · <span className={cy.side === "short" ? "down" : "up"}>{SIDE_KO[cy.side ?? "long"]}</span></span>
          <div className="kv"><span className="muted">진입가</span><span className="mono">{cy.entry ?? "체결 확인 중"}</span></div>
          <div className="kv"><span className="muted">손절 (추적)</span><span className="mono down">{cy.stop ?? "-"}</span></div>
          <div className="kv"><span className="muted">진입 후 {cy.side === "long" ? "최고가" : "최저가"}</span><span className="mono">{cy.extreme ?? "-"}</span></div>
          <div className="kv"><span className="muted">최초 최대 손실 / 증거금</span><span className="mono">{n2(cy.maxLoss)} / {n2(cy.margin)}</span></div>
          {pos && (
            <div className="kv"><span className="muted">포지션</span><span className={`mono ${pos.upl >= 0 ? "up" : "down"}`}>{+pos.coin.toFixed(6)} @ {pos.avg} ({pos.upl >= 0 ? "+" : ""}{n2(pos.upl)})</span></div>
          )}
          <div className="tiny muted">목표가 없이 추세가 꺾여 추적 손절에 걸릴 때까지 보유합니다.</div>
        </div>
      )}

      {/* 누적 성과 */}
      <div className="card">
        <span className="section-title">성과</span>
        <div className="kv"><span className="muted">사이클</span><span className="mono">{st.stats.cycles}회 · 승률 {st.stats.cycles ? ((st.stats.wins / st.stats.cycles) * 100).toFixed(0) : 0}%</span></div>
        <div className="kv"><span className="muted">누적 손익</span><span className={`mono ${st.stats.pnl >= 0 ? "up" : "down"}`}>{n2(st.stats.pnl)} USDT</span></div>
        <div className="kv"><span className="muted">오늘 손익</span><span className={`mono ${st.daily.pnl >= 0 ? "up" : "down"}`}>{n2(st.daily.pnl)} USDT</span></div>
      </div>

      {/* 설정 */}
      <div className="card bot-form">
        <div className="row between">
          <span className="section-title">설정</span>
          {running && <span className="tiny muted">실행 중에는 바꿀 수 없음</span>}
        </div>
        <label>종목</label>
        <div className="row">
          <input disabled value={cfg.instId.replace("-SWAP", "")} />
          <button disabled={running || cfg.instId === instId} onClick={() => set("instId", instId)}>현재 차트 종목</button>
        </div>
        <label>방향</label>
        <select disabled={running} value={cfg.direction} onChange={(e) => set("direction", e.target.value as Direction)}>
          {(Object.keys(DIR_KO) as Direction[]).map((d) => <option key={d} value={d}>{DIR_KO[d]}{d === "both" ? " (권장)" : ""}</option>)}
        </select>
        <label>진입 신호 (4시간봉)</label>
        <select disabled={running} value={cfg.signal} onChange={(e) => set("signal", e.target.value as SignalKind)}>
          {(Object.keys(SIGNAL_KO) as SignalKind[]).map((k) => <option key={k} value={k}>{SIGNAL_KO[k]}{k === "breakout" ? " (기본)" : ""}</option>)}
        </select>
        <div className="grid2">
          <div><label>초기 손절 (진입가∓×ATR)</label>{num("slAtr")}</div>
          <div><label>추적 손절 (고점∓×ATR)</label>{num("trailAtr")}</div>
          <div><label>1회 최대 손실 USDT</label>{num("riskUsdt")}</div>
          <div><label>최대 증거금 USDT</label>{num("budget")}</div>
          <div><label>일일 손실 한도</label>{num("maxDailyLoss")}</div>
        </div>
        <label className="check"><input type="checkbox" disabled={running} checked={cfg.eventBlackout} onChange={(e) => set("eventBlackout", e.target.checked)} /> 미국 주요 지표 1시간 전~30분 후 진입 금지</label>
        <div className="grid2">
          <div><label>증거금 모드</label><select disabled={running} value={cfg.mgnMode} onChange={(e) => set("mgnMode", e.target.value as BotConfig["mgnMode"])}><option value="cross">교차</option><option value="isolated">격리</option></select></div>
          <div style={{ alignSelf: "end" }}><button className="ghost small" disabled={running} onClick={() => setCfg(st.config)}>저장된 값으로</button></div>
        </div>
      </div>

      {/* 백테스트 */}
      <div className="card">
        <span className="section-title">백테스트 (현재 설정)</span>
        <div className="row">
          <select value={bt.days} onChange={(e) => setBt({ ...bt, days: Number(e.target.value) })}>
            {[90, 180, 365, 730, 1460].map((d) => <option key={d} value={d}>최근 {d >= 365 ? `${d / 365}년` : `${d}일`}</option>)}
          </select>
          <select value={bt.source} onChange={(e) => setBt({ ...bt, source: e.target.value as "live" | "demo" })}>
            <option value="live">실거래 시세</option>
            <option value="demo">데모 시세</option>
          </select>
          <button disabled={bt.running} onClick={runBacktest}>{bt.running ? "계산 중…" : "실행"}</button>
        </div>
        {bt.err && <div className="down small">{bt.err}</div>}
        {bt.res && (
          <>
            <div className="kv"><span className="muted">손익</span><span className={`mono ${bt.res.pnl >= 0 ? "up" : "down"}`}>{n2(bt.res.pnl)} USDT</span></div>
            <div className="kv"><span className="muted">거래 · 승률</span><span className="mono">{bt.res.trades.length}회 · {(bt.res.winRate * 100).toFixed(0)}%</span></div>
            <div className="kv"><span className="muted">최대 낙폭</span><span className="mono">{n2(bt.res.maxDrawdown)} USDT</span></div>
            <div className="kv"><span className="muted">같은 기간 단순 보유</span><span className={`mono ${bt.res.holdReturn >= 0 ? "up" : "down"}`}>{bt.res.holdReturn.toFixed(1)}%</span></div>
            <div className="bt-trades">
              {bt.res.trades.slice(-8).reverse().map((t, i) => (
                <div key={i} className="kv tiny">
                  <span className="muted">{time(t.entryTime * 1000)} {t.side === "long" ? "롱" : "숏"} · {Math.round(t.bars / 6)}일 보유</span>
                  <span className={t.pnl >= 0 ? "up" : "down"}>{t.pnl >= 0 ? "+" : ""}{n2(t.pnl)}</span>
                </div>
              ))}
            </div>
            <div className="tiny muted">레버리지 {bt.res.lever}x · 시장가 수수료 0.05% 반영 · 슬리피지·펀딩비·일일 한도·지표 회피는 미반영. 과거 성과가 앞으로를 보장하지 않습니다.</div>
          </>
        )}
      </div>

      {/* 로그 */}
      <div className="card">
        <div className="row between">
          <span className="section-title">기록</span>
          <button className="ghost tiny" onClick={() => act({ action: "clearLog" })}>지우기</button>
        </div>
        <div className="bot-log">
          {st.log.length === 0 && <div className="muted small">아직 기록이 없습니다</div>}
          {st.log.map((l, i) => (
            <div key={i} className={`bot-line ${l.level}`}>
              <span className="mono muted">{time(l.t)}</span> {l.msg}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
