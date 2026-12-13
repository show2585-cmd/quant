"use client";
import { useEffect, useState } from "react";
import { okx, placeBatch, floorTo, roundTo, type Instrument } from "@/lib/api";
import { closeOrder, coinToContracts, contractsToCoin, gridOrders, openOrder, tpslPrices, type Dist, type Level, type MgnMode, type PosMode, type Side } from "@/lib/orders";
import { sideOf, type Balance, type Position } from "@/lib/useAccount";
import { useConfirm } from "@/components/Confirm";
import { RefreshCw, Settings } from "lucide-react";

export type Draft = {
  tab: "open" | "close";
  ordType: "limit" | "market" | "scale";
  price: string;
  follow: boolean; // 현재가 자동 따라가기
  qty: string; // 코인 수량
  pct: number; // 수량 % (OPEN: 사용 가능 증거금 기준, CLOSE: 포지션 기준)
  tp: Level;
  sl: Level;
  scale: { near: string; far: string; n: string; priceDist: Dist; sizeDist: Dist };
  preview: boolean;
};

export const DEFAULT_DRAFT: Draft = {
  tab: "open",
  ordType: "limit",
  price: "",
  follow: true,
  qty: "",
  pct: 0,
  tp: { mode: "pct", value: "" },
  sl: { mode: "pct", value: "" },
  scale: { near: "1", far: "2", n: "10", priceDist: "equal", sizeDist: "equal" },
  preview: false,
};

/** 화면에 쓰는 지정가: 따라가기면 현재가 */
export const effectivePrice = (d: Draft, last: number | null, tickSz: string) =>
  d.follow && last ? roundTo(last, tickSz) : d.price;

type Props = {
  inst: Instrument;
  lastPrice: number | null;
  draft: Draft;
  setDraft: (fn: (d: Draft) => Draft) => void;
  posMode: PosMode;
  mgnMode: MgnMode;
  setMgnMode: (m: MgnMode) => void;
  balance: Balance | null;
  positions: Position[];
  confirmOn: boolean;
  setConfirmOn: (v: boolean) => void;
  onDone: () => void;
};

const DIST_PRICE: Record<Dist, string> = { equal: "균등", far: "먼 쪽 촘촘", near: "가까운 쪽 촘촘" };
const DIST_SIZE: Record<Dist, string> = { equal: "균등", far: "먼 쪽 크게", near: "가까운 쪽 크게" };
const OPEN_PCTS = [0, 5, 25, 50, 75];
const CLOSE_PCTS = [0, 25, 50, 75, 100];

const fmt = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function OrderPanel(props: Props) {
  const { inst, lastPrice, draft, setDraft, posMode, mgnMode, balance, positions } = props;
  const confirm = useConfirm();
  const [lever, setLever] = useState("");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const coin = inst.ctValCcy;
  const isOpen = draft.tab === "open";
  const px = effectivePrice(draft, lastPrice, inst.tickSz);
  const refPx = draft.ordType === "limit" ? Number(px) : lastPrice ?? 0;

  useEffect(() => {
    okx<{ lever: string }>("GET", `/api/v5/account/leverage-info?instId=${inst.instId}&mgnMode=${mgnMode}`)
      .then((r) => setLever(r[0]?.lever ?? ""))
      .catch(() => setLever(""));
  }, [inst.instId, mgnMode]);

  // CLOSE 탭에는 스케일오더가 없습니다.
  useEffect(() => {
    if (draft.tab === "close" && draft.ordType === "scale") setDraft((d) => ({ ...d, ordType: "limit" }));
  }, [draft.tab, draft.ordType, setDraft]);

  const usdt = balance?.details.find((d) => d.ccy === "USDT");
  const avail = Number(usdt?.availBal || 0);
  const usdtEq = Number(usdt?.eq || 0);
  const usdtUpl = Number(usdt?.upl || 0);
  const usedMargin = Number(usdt?.frozenBal || 0);
  const maxCoin = refPx > 0 && Number(lever) > 0 ? (avail * Number(lever)) / refPx : 0;
  const posOf = (side: Side) => positions.find((p) => p.instId === inst.instId && sideOf(p) === side);
  const posCoin = (side: Side) => contractsToCoin(Math.abs(Number(posOf(side)?.pos ?? 0)), inst);

  const setPct = (pct: number) => {
    if (isOpen) set({ pct, qty: pct ? floorTo((maxCoin * pct) / 100, String(Number(inst.lotSz) * Number(inst.ctVal))) : "" });
    else set({ pct, qty: "" });
  };

  const run = async (fn: () => Promise<string | null>) => {
    setBusy(true);
    setStatus(null);
    try {
      const msg = await fn();
      if (msg) {
        setStatus({ ok: true, text: msg });
        props.onDone();
      }
    } catch (e) {
      setStatus({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const applyLever = () =>
    run(async () => {
      const sides = mgnMode === "isolated" && posMode === "long_short_mode" ? ["long", "short"] : [undefined];
      for (const posSide of sides) {
        await okx("POST", "/api/v5/account/set-leverage", { instId: inst.instId, lever, mgnMode, ...(posSide && { posSide }) });
      }
      return `레버리지 ${lever}x 적용`;
    });

  const tpslText = (t: { tp?: string; sl?: string }) => [t.tp && `TP ${t.tp}`, t.sl && `SL ${t.sl}`].filter(Boolean).join(" · ");
  const label = (side: Side) => `${isOpen ? "OPEN" : "CLOSE"} ${side === "long" ? "LONG" : "SHORT"}`;

  const open = (side: Side) =>
    run(async () => {
      const contracts = coinToContracts(Number(draft.qty), inst);
      if (!(Number(contracts) >= Number(inst.minSz))) throw new Error(`수량이 최소 주문 단위(${contractsToCoin(+inst.minSz, inst)} ${coin})보다 작습니다`);

      if (draft.ordType === "scale") {
        if (!lastPrice) throw new Error("현재가를 아직 받지 못했습니다");
        const grid = gridOrders({
          base: lastPrice,
          side,
          nearPct: +draft.scale.near,
          farPct: +draft.scale.far,
          count: +draft.scale.n,
          totalContracts: +contracts,
          priceDist: draft.scale.priceDist,
          sizeDist: draft.scale.sizeDist,
          inst,
        });
        if (!grid.length) throw new Error("최소 수량 이상인 주문이 없습니다. 총 수량을 늘리거나 그리드 수를 줄이세요");
        const ok = await confirm(`${inst.instId} ${label(side)} 스케일오더`, [
          `${grid.length}개 지정가 · ${grid[0].px} ~ ${grid[grid.length - 1].px}`,
          `총 ${draft.qty} ${coin} (${contracts}계약)`,
          ...(draft.tp.value || draft.sl.value ? [`주문마다 TP ${draft.tp.value || "-"}${draft.tp.mode === "pct" ? "%" : ""} · SL ${draft.sl.value || "-"}${draft.sl.mode === "pct" ? "%" : ""}`] : []),
        ]);
        if (!ok) return null;
        const res = await placeBatch(
          grid.map((g) =>
            openOrder({ instId: inst.instId, ordType: "limit", px: g.px, sz: g.sz, mgnMode, posMode, side, tpsl: tpslPrices(side, +g.px, draft.tp, draft.sl, inst.tickSz) }),
          ),
        );
        if (res.failed.length) throw new Error(`${res.ok}개 성공, ${res.failed.length}개 실패: ${res.failed[0]}`);
        return `스케일오더 ${res.ok}개 접수`;
      }

      const ordType = draft.ordType;
      const entry = ordType === "limit" ? Number(px) : lastPrice ?? 0;
      const tpsl = tpslPrices(side, entry, draft.tp, draft.sl, inst.tickSz);
      const ok = await confirm(`${inst.instId} ${label(side)}`, [
        `${ordType === "limit" ? `지정가 ${px}` : "시장가"} · ${draft.qty} ${coin} (${contracts}계약)`,
        ...(tpslText(tpsl) ? [tpslText(tpsl)] : []),
        `${mgnMode === "cross" ? "교차" : "격리"} ${lever}x`,
      ]);
      if (!ok) return null;
      await okx("POST", "/api/v5/trade/order", openOrder({ instId: inst.instId, ordType, px, sz: contracts, mgnMode, posMode, side, tpsl }));
      return `${label(side)} 주문 접수`;
    });

  const close = (side: Side) =>
    run(async () => {
      const pos = posOf(side);
      if (!pos) throw new Error(`닫을 ${side === "long" ? "롱" : "숏"} 포지션이 없습니다`);
      const held = Math.abs(Number(pos.pos));
      const contracts =
        draft.pct > 0 ? floorTo((held * draft.pct) / 100, inst.lotSz) : floorTo(Math.min(+coinToContracts(Number(draft.qty), inst), held), inst.lotSz);
      if (!(Number(contracts) > 0)) throw new Error("수량을 입력하거나 %를 고르세요");
      const ordType = draft.ordType === "market" ? "market" : "limit";
      const ok = await confirm(`${inst.instId} ${label(side)}`, [
        `${ordType === "limit" ? `지정가 ${px}` : "시장가"} · ${contractsToCoin(+contracts, inst)} ${coin} (${contracts}계약 / 보유 ${held})`,
      ]);
      if (!ok) return null;
      await okx("POST", "/api/v5/trade/order", closeOrder({ instId: inst.instId, ordType, px, sz: contracts, mgnMode: pos.mgnMode, posMode, side }));
      return `${label(side)} 주문 접수`;
    });

  const notional = Number(draft.qty) * refPx;
  const estPnl = (side: Side) => {
    const pos = posOf(side);
    if (!pos || !refPx) return null;
    const q = draft.pct > 0 ? posCoin(side) * (draft.pct / 100) : Math.min(Number(draft.qty) || 0, posCoin(side));
    return (side === "long" ? refPx - Number(pos.avgPx) : Number(pos.avgPx) - refPx) * q;
  };

  const levelInput = (key: "tp" | "sl", title: string) => (
    <div className="col">
      <label>{title}</label>
      <div className="row">
        <input
          value={draft[key].value}
          placeholder="0"
          inputMode="decimal"
          onChange={(e) => set({ [key]: { ...draft[key], value: e.target.value } } as Partial<Draft>)}
        />
        <button
          className="unit-btn"
          title="% ↔ 가격 전환"
          onClick={() => set({ [key]: { mode: draft[key].mode === "pct" ? "price" : "pct", value: "" } } as Partial<Draft>)}
        >
          {draft[key].mode === "pct" ? "%" : "가격"}
        </button>
      </div>
    </div>
  );

  return (
    <div className="panel order">
      <div className="row between">
        <div className="seg small-seg">
          {(["cross", "isolated"] as const).map((m) => (
            <button key={m} className={mgnMode === m ? "on" : ""} onClick={() => props.setMgnMode(m)}>
              {m === "cross" ? "교차" : "격리"}
            </button>
          ))}
        </div>
        <div className="row">
          <input className="lever" value={lever} onChange={(e) => setLever(e.target.value)} inputMode="numeric" />
          <span className="unit">x</span>
          <button onClick={applyLever} disabled={busy || !lever}>적용</button>
          <div className="pop-wrap">
            <button title="주문 패널 설정" onClick={() => setShowSettings((v) => !v)}><Settings size={14} /></button>
            {showSettings && (
              <div className="popover right">
                <label className="check">
                  <input type="checkbox" checked={props.confirmOn} onChange={(e) => props.setConfirmOn(e.target.checked)} />
                  주문 전 확인
                </label>
                <div className="muted small">주문 버튼, 빠른 주문, 차트 주문선 드래그·× 취소 때 확인창을 띄웁니다.</div>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="tabs2">
        <button className={isOpen ? "on" : ""} onClick={() => set({ tab: "open", pct: 0, qty: "" })}>OPEN</button>
        <button className={!isOpen ? "on" : ""} onClick={() => set({ tab: "close", pct: 0, qty: "" })}>CLOSE</button>
      </div>
      <div className="subtabs">
        {(isOpen ? (["limit", "market", "scale"] as const) : (["limit", "market"] as const)).map((t) => (
          <button key={t} className={draft.ordType === t ? "on" : ""} onClick={() => set({ ordType: t })}>
            {t === "limit" ? "지정가" : t === "market" ? "시장가" : "스케일오더"}
          </button>
        ))}
      </div>

      <div className="row between"><span className="muted">현재가</span><span>{lastPrice ?? "-"}</span></div>

      {draft.ordType === "limit" && (
        <>
          <label>가격 <span className="muted">· 차트 노란 선 드래그 가능</span></label>
          <div className="row">
            <input value={px} onChange={(e) => set({ price: e.target.value, follow: false })} inputMode="decimal" />
            <button title="현재가로 설정" onClick={() => lastPrice && set({ price: roundTo(lastPrice, inst.tickSz), follow: false })}>현재가</button>
            <button
              className={draft.follow ? "on" : ""}
              title={draft.follow ? "현재가 자동 따라가기 켜짐 — 누르면 지금 가격으로 고정" : "현재가 자동 따라가기"}
              onClick={() => set({ follow: !draft.follow, price: px })}
            >
              <RefreshCw size={13} />
            </button>
          </div>
        </>
      )}

      {draft.ordType === "scale" && (
        <>
          <label>가격 범위 (현재가 대비 %)</label>
          <div className="row">
            <input value={draft.scale.near} onChange={(e) => set({ scale: { ...draft.scale, near: e.target.value } })} placeholder="근거리" />
            <span className="unit">~</span>
            <input value={draft.scale.far} onChange={(e) => set({ scale: { ...draft.scale, far: e.target.value } })} placeholder="원거리" />
            <span className="unit">%</span>
          </div>
          <label>그리드 수</label>
          <input value={draft.scale.n} onChange={(e) => set({ scale: { ...draft.scale, n: e.target.value } })} inputMode="numeric" />
          <div className="row">
            <div className="col">
              <label>가격 분배</label>
              <select value={draft.scale.priceDist} onChange={(e) => set({ scale: { ...draft.scale, priceDist: e.target.value as Dist } })}>
                {Object.entries(DIST_PRICE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div className="col">
              <label>수량 분배</label>
              <select value={draft.scale.sizeDist} onChange={(e) => set({ scale: { ...draft.scale, sizeDist: e.target.value as Dist } })}>
                {Object.entries(DIST_SIZE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
          </div>
        </>
      )}

      <label>{draft.ordType === "scale" ? "총 수량" : "수량"} ({coin})</label>
      <input
        value={!isOpen && draft.pct > 0 ? `포지션의 ${draft.pct}%` : draft.qty}
        onChange={(e) => set({ qty: e.target.value.replace(/[^0-9.]/g, ""), pct: 0 })}
        inputMode="decimal"
        placeholder="0"
      />
      <input type="range" min={0} max={isOpen ? 75 : 100} value={draft.pct} onChange={(e) => setPct(Number(e.target.value))} />
      <div className="pcts">
        {(isOpen ? OPEN_PCTS : CLOSE_PCTS).map((p) => (
          <button key={p} className={draft.pct === p ? "on" : ""} onClick={() => setPct(p)}>{p}%</button>
        ))}
      </div>
      {isOpen ? (
        <div className="muted small">
          청산 보호를 위해 최대 75% · 사용 가능 {avail.toFixed(2)} USDT · 최대 ≈ {maxCoin ? +maxCoin.toFixed(4) : 0} {coin}
        </div>
      ) : (
        <div className="muted small">
          종료 가능 L: {+posCoin("long").toFixed(6)} / S: {+posCoin("short").toFixed(6)} {coin}
        </div>
      )}

      {isOpen && (
        <div className="row">
          {levelInput("tp", "TP")}
          {levelInput("sl", "SL")}
        </div>
      )}
      {isOpen && draft.ordType !== "scale" && (
        <div className="row between small"><span className="muted">필요 마진</span><span>{lever && notional ? `${(notional / Number(lever)).toFixed(2)} USDT` : "-"}</span></div>
      )}
      {!isOpen && (
        <div className="row between small">
          <span className="muted">예상 수익</span>
          <span>
            L: {estPnl("long")?.toFixed(2) ?? "-"} / S: {estPnl("short")?.toFixed(2) ?? "-"} USDT
          </span>
        </div>
      )}

      {draft.ordType === "scale" && (
        <button className={draft.preview ? "on" : ""} onClick={() => set({ preview: !draft.preview })}>
          {draft.preview ? "미리보기 끄기" : "미리보기 (차트에 롱/숏 그리드 표시)"}
        </button>
      )}

      <div className="row buttons">
        <button className="buy" disabled={busy} onClick={() => (isOpen ? open("long") : close("long"))}>{label("long")}</button>
        <button className="sell" disabled={busy} onClick={() => (isOpen ? open("short") : close("short"))}>{label("short")}</button>
      </div>

      {status && <div className={`status ${status.ok ? "up" : "down"}`}>{status.text}</div>}

      <div className="wallet">
        <div className="row between">
          <span className="section-title">계정</span>
          <span className="muted tiny">{posMode === "long_short_mode" ? "양방향(롱/숏)" : "단방향(넷)"} · {mgnMode === "cross" ? "교차" : "격리"}</span>
        </div>
        <div className="wallet-total mono">{balance ? `$${fmt(Number(balance.totalEq))}` : "-"}<span className="muted tiny"> 총자산</span></div>
        <div className="kv"><span className="muted">USDT 잔고</span><span className="mono">{fmt(usdtEq)}</span></div>
        <div className="kv"><span className="muted">사용 가능</span><span className="mono">{fmt(avail)}</span></div>
        <div className="kv"><span className="muted">사용 중 (포지션·주문)</span><span className="mono">{fmt(usedMargin)}</span></div>
        <div className="kv">
          <span className="muted">미실현 손익</span>
          <span className={`mono ${usdtUpl > 0 ? "up" : usdtUpl < 0 ? "down" : ""}`}>{usdtUpl > 0 ? "+" : ""}{fmt(usdtUpl)}</span>
        </div>
        {(["long", "short"] as const).map((s) => {
          const p = posOf(s);
          if (!p) return null;
          const upl = Number(p.upl);
          return (
            <div className="kv" key={s}>
              <span className={s === "long" ? "up" : "down"}>{inst.instId.replace("-SWAP", "")} {s === "long" ? "롱" : "숏"} {+posCoin(s).toFixed(6)} {coin}</span>
              <span className={`mono ${upl >= 0 ? "up" : "down"}`}>{upl >= 0 ? "+" : ""}{fmt(upl)} ({(Number(p.uplRatio) * 100).toFixed(2)}%)</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
