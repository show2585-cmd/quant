"use client";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Chart, { TZ, type ChartLine } from "@/components/Chart";
import OrderPanel, { DEFAULT_DRAFT, effectivePrice, type Draft } from "@/components/OrderPanel";
import AccountPanel from "@/components/AccountPanel";
import WhalePanel from "@/components/WhalePanel";
import MarketHeader from "@/components/MarketHeader";
import { AlertMenu, DrawingToolbar, IndicatorMenu } from "@/components/ChartTools";
import { DEFAULT_LINE_ALERT, useLineAlerts, type LineAlertConfig } from "@/lib/useLineAlerts";
import { QuickOrder } from "@/components/QuickOrder";
import { ConfirmProvider, useConfirm } from "@/components/Confirm";
import { okx, type Instrument } from "@/lib/api";
import { publicSocket } from "@/lib/okx-ws";
import { useAccount } from "@/lib/useAccount";
import { useCalendar, useLiquidations } from "@/lib/useMarket";
import { CalendarPanel, DEFAULT_CAL_FILTER, filterEvents, type CalFilter } from "@/components/Calendar";
import { MarketPanel, TopTraderPanel } from "@/components/SidePanels";
import { TechPanel } from "@/components/TechPanel";
import { BotPanel } from "@/components/BotPanel";
import { SymbolSearch } from "@/components/SymbolSearch";
import { titleKo } from "@/lib/econ-ko";
import { Bot, CalendarDays, ChevronDown, ChevronsLeft, Fish, Gauge, Scale, Sparkles, TrendingUpDown, X, type LucideIcon } from "lucide-react";
import { Loading } from "@/components/Loading";
import { LogoMark } from "@/components/LogoMark";
import { useLocal } from "@/lib/useLocal";
import { TRADING } from "@/lib/mode";
import { coinToContracts, contractsToCoin, gridOrders, openOrder, tpslPrices, type MgnMode, type Side } from "@/lib/orders";
import { DEFAULT_INDICATORS, withDefaultIndicators, type ActiveIndicator } from "@/lib/indicators";
import type { Drawing, Tool } from "@/lib/drawings";

const BARS = ["1m", "3m", "5m", "15m", "30m", "1H", "4H", "1D", "1W", "1M"];
const LAYOUTS = { "1": 1, "2H": 2, "2V": 2, "3": 3, "4": 4 } as const;
type Layout = keyof typeof LAYOUTS;
type Cell = { instId: string; bar: string };
type Ticker = { last: string; open24h: string; high24h: string; low24h: string; volCcy24h: string };
const DEMO = process.env.NEXT_PUBLIC_OKX_DEMO === "1";

// EMA 50·200 기본 적용(저장된 지표 목록에도 한 번만). 화면을 그리기 전에 저장소를 고쳐 둡니다.
if (typeof window !== "undefined" && !localStorage.getItem("emaDefault")) {
  try {
    const saved = JSON.parse(localStorage.getItem("indicators") ?? "[]");
    localStorage.setItem("indicators", JSON.stringify(withDefaultIndicators(Array.isArray(saved) ? saved : [])));
  } catch {
    localStorage.setItem("indicators", JSON.stringify(DEFAULT_INDICATORS));
  }
  localStorage.setItem("emaDefault", "1");
}

export default function TradeApp() {
  const [settings, setSettings] = useLocal("settings", { confirm: true, whaleMin: 100000, liqMin: 0, liqScope: "inst" as "inst" | "all" });
  return (
    <ConfirmProvider enabled={settings.confirm}>
      <Terminal settings={settings} setSettings={setSettings} />
    </ConfirmProvider>
  );
}

type Settings = { confirm: boolean; whaleMin: number; liqMin: number; liqScope: "inst" | "all" };

function Terminal({ settings, setSettings }: { settings: Settings; setSettings: (fn: (s: Settings) => Settings) => void }) {
  const confirm = useConfirm();
  const [instruments, setInstruments] = useState<Record<string, Instrument>>({});
  const [layout, setLayout] = useLocal<Layout>("layout", "1");
  const [cells, setCells] = useLocal<Cell[]>("cells", [
    { instId: "BTC-USDT-SWAP", bar: "15m" },
    { instId: "BTC-USDT-SWAP", bar: "1H" },
    { instId: "ETH-USDT-SWAP", bar: "15m" },
    { instId: "SOL-USDT-SWAP", bar: "15m" },
  ]);
  const [activeCell, setActiveCell] = useLocal("activeCell", 0);
  const [indicators, setIndicators] = useLocal<ActiveIndicator[]>("indicators", DEFAULT_INDICATORS);
  const [showLiq, setShowLiq] = useLocal("showLiq", false);
  const [showCal, setShowCal] = useLocal("showCal", true);
  const [aiDraw, setAiDraw] = useLocal("aiDraw", false);
  const [lineAlert, setLineAlert] = useLocal<LineAlertConfig>("lineAlert", DEFAULT_LINE_ALERT);
  const [calFilter, setCalFilter] = useLocal<CalFilter>("calFilter", DEFAULT_CAL_FILTER);
  const mobile = useMobile();
  // 모바일에선 바텀시트가 차트를 가리므로 처음엔 닫아 둡니다.
  const [side, setSide] = useLocal<SideTab | null>("side", isMobile() ? null : "whale");
  const [recent, setRecent] = useLocal<string[]>("recentInst", []);
  const [searchOpen, setSearchOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [drawingsBy, setDrawingsBy] = useLocal<Record<string, Drawing[]>>("drawings", {});
  const [tool, setTool] = useState<Tool>("select");
  const [magnet, setMagnet] = useLocal("magnet", false);
  const [continuous, setContinuous] = useLocal("continuous", false);
  const [hidden, setHidden] = useState(false);
  const [mgnMode, setMgnMode] = useLocal<MgnMode>("mgnMode", "cross");
  const [draft, setDraft] = useState<Draft>(DEFAULT_DRAFT);
  const [quick, setQuick] = useState<{ cell: number; price: string; x: number; y: number; last: number } | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [ticker, setTicker] = useState<Ticker | null>(null);
  // 차트별 최신 종가(차트가 갱신, 이벤트 핸들러에서만 읽음)
  const [lastRefs] = useState(() => Array.from({ length: 4 }, () => ({ current: 0 })));

  const count = LAYOUTS[layout];
  const active = Math.min(activeCell, count - 1);
  const instId = cells[active].instId;
  const inst = instruments[instId];
  const lastPrice = ticker ? Number(ticker.last) : null;
  const account = useAccount(TRADING);
  const { refresh, posMode } = account;
  const liqs = useLiquidations(instruments, instId);
  const cal = useCalendar();
  const chartEvents = useMemo(
    () => (showCal ? filterEvents(cal.events, calFilter).map((e) => ({ t: e.ts / 1000 + TZ, label: titleKo(e.title) })) : []),
    [cal.events, calFilter, showCal],
  );

  useEffect(() => {
    okx<Instrument & { settleCcy: string; state: string }>("GET", "/api/v5/public/instruments?instType=SWAP")
      .then((rows) => setInstruments(Object.fromEntries(rows.filter((r) => r.settleCcy === "USDT" && r.state === "live").map((r) => [r.instId, r]))))
      .catch((e) => console.error("instruments", e));
  }, []);

  useEffect(() => {
    const unsub = publicSocket().subscribe({ channel: "tickers", instId }, (m) => setTicker(m.data[0]));
    return () => {
      unsub();
      setTicker(null);
    };
  }, [instId]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000); // 일정 패널 카운트다운용
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  const updateCell = (i: number, patch: Partial<Cell>) => setCells((c) => c.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const selectInst = (id: string) => {
    updateCell(active, { instId: id });
    setRecent((r) => [id, ...r.filter((x) => x !== id)].slice(0, 6));
    setDraft((d) => ({ ...d, price: "", follow: true, qty: "", pct: 0 }));
    setQuick(null);
  };

  // `/` 또는 Ctrl/⌘+K: 종목 검색 (입력칸에 타이핑 중이면 무시)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest("input, textarea, select, [contenteditable]");
      if ((e.key === "/" && !typing && !e.metaKey && !e.ctrlKey) || (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // 모바일: 바텀시트·종목 검색이 열려 있으면 뒤로가기(안드로이드 back 버튼)로 닫습니다.
  const overlay = searchOpen || (mobile && side !== null);
  useEffect(() => {
    if (!overlay) return;
    history.pushState({ overlay: true }, "");
    const onPop = () => {
      setSide(null);
      setSearchOpen(false);
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      if (history.state?.overlay) history.back(); // 버튼으로 닫았으면 넣어 둔 기록을 치움
    };
  }, [overlay, setSide]);

  useLineAlerts(lineAlert, (text) => setNotice({ ok: true, text }));

  const fail = (e: unknown) => setNotice({ ok: false, text: (e as Error).message });

  // ── 차트 주문선 ─────────────────────────────────────────
  const linesFor = (i: number): ChartLine[] => {
    const id = cells[i].instId;
    const out: ChartLine[] = [];
    if (TRADING && i === active && inst) {
      const px = effectivePrice(draft, lastPrice, inst.tickSz);
      if (draft.ordType === "limit" && Number(px))
        out.push({ id: "draft-price", price: +px, color: "#f0b90b", title: `지정가 ${draft.qty || ""}`, draggable: true, dashed: true });
      if (draft.tab === "open" && draft.ordType !== "scale") {
        if (draft.tp.mode === "price" && Number(draft.tp.value)) out.push({ id: "draft-tp", price: +draft.tp.value, color: "#26a69a", title: "TP", draggable: true, dashed: true });
        if (draft.sl.mode === "price" && Number(draft.sl.value)) out.push({ id: "draft-sl", price: +draft.sl.value, color: "#ef5350", title: "SL", draggable: true, dashed: true });
      }
      if (draft.ordType === "scale" && draft.preview && lastPrice) {
        const total = Math.max(Number(coinToContracts(Number(draft.qty) || 0, inst)), Number(inst.minSz) * Number(draft.scale.n));
        for (const side of ["long", "short"] as Side[]) {
          gridOrders({ base: lastPrice, side, nearPct: +draft.scale.near, farPct: +draft.scale.far, count: +draft.scale.n, totalContracts: total, priceDist: draft.scale.priceDist, sizeDist: draft.scale.sizeDist, inst }).forEach((g, k) =>
            out.push({ id: `pv-${side}-${k}`, price: +g.px, color: side === "long" ? "rgba(38,166,154,.6)" : "rgba(239,83,80,.6)", title: "", dashed: true }),
          );
        }
      }
    }
    for (const o of account.orders) {
      if (o.instId !== id || !Number(o.px)) continue;
      out.push({
        id: `order-${o.ordId}`,
        price: +o.px,
        color: o.side === "buy" ? "#26a69a" : "#ef5350",
        title: `${o.side === "buy" ? "매수" : "매도"} ${o.sz}`,
        draggable: true,
        cancelable: true,
      });
    }
    for (const p of account.positions) {
      if (p.instId !== id) continue;
      const long = p.posSide === "long" || (p.posSide === "net" && Number(p.pos) > 0);
      out.push({ id: `pos-${p.posSide}`, price: +p.avgPx, color: "#c9d1d9", title: `${long ? "롱" : "숏"} ${Math.abs(+p.pos)} · ${Number(p.upl).toFixed(2)}` });
      if (Number(p.liqPx)) out.push({ id: `liq-${p.posSide}`, price: +p.liqPx, color: "#ff9800", title: "청산", dashed: true });
    }
    return out;
  };

  const orderOf = (id: string) => account.orders.find((o) => `order-${o.ordId}` === id);

  const onLineChange = (cellInst: string) => (id: string, price: string, done: boolean) => {
    if (id === "draft-price") setDraft((d) => ({ ...d, price, follow: false }));
    else if (id === "draft-tp") setDraft((d) => ({ ...d, tp: { mode: "price", value: price } }));
    else if (id === "draft-sl") setDraft((d) => ({ ...d, sl: { mode: "price", value: price } }));
    else if (id.startsWith("order-") && done) {
      const o = orderOf(id);
      if (!o || o.px === price) return;
      confirm(`${cellInst} 주문 가격 정정`, [`${o.side === "buy" ? "매수" : "매도"} ${o.sz} · ${o.px} → ${price}`])
        .then(async (ok) => {
          if (!ok) return;
          await okx("POST", "/api/v5/trade/amend-order", { instId: cellInst, ordId: o.ordId, newPx: price });
          setNotice({ ok: true, text: `정정 접수: ${price}` });
        })
        .catch(fail)
        .finally(refresh);
    }
  };

  const onLineCancel = (cellInst: string) => (id: string) => {
    const o = orderOf(id);
    if (!o) return;
    confirm(`${cellInst} 주문 취소`, [`${o.side === "buy" ? "매수" : "매도"} ${o.px} × ${o.sz}`])
      .then(async (ok) => {
        if (!ok) return;
        await okx("POST", "/api/v5/trade/cancel-order", { instId: cellInst, ordId: o.ordId });
        setNotice({ ok: true, text: "취소 접수" });
      })
      .catch(fail)
      .finally(refresh);
  };

  // ── Shift+클릭 빠른 주문 ─────────────────────────────────
  const submitQuick = async (side: Side, qty: string) => {
    if (!quick) return;
    const cellInst = cells[quick.cell].instId;
    const si = instruments[cellInst];
    try {
      const contracts = coinToContracts(Number(qty), si);
      if (!(Number(contracts) >= Number(si.minSz))) throw new Error(`수량이 최소 단위(${contractsToCoin(+si.minSz, si)} ${si.ctValCcy})보다 작습니다`);
      const tpsl = tpslPrices(side, +quick.price, draft.tp, draft.sl, si.tickSz);
      const ok = await confirm(`${cellInst} 빠른 주문 ${side === "long" ? "롱" : "숏"}`, [
        `지정가 ${quick.price} · ${qty} ${si.ctValCcy} (${contracts}계약)`,
        ...(tpsl.tp || tpsl.sl ? [`TP ${tpsl.tp ?? "-"} · SL ${tpsl.sl ?? "-"}`] : []),
      ]);
      if (!ok) return;
      await okx("POST", "/api/v5/trade/order", openOrder({ instId: cellInst, ordType: "limit", px: quick.price, sz: contracts, mgnMode, posMode, side, tpsl }));
      setNotice({ ok: true, text: `빠른 주문 접수: ${side === "long" ? "롱" : "숏"} ${quick.price}` });
      setQuick(null);
      refresh();
    } catch (e) {
      fail(e);
    }
  };

  const liqByInst = useMemo(() => {
    const m: Record<string, typeof liqs> = {};
    for (const l of liqs) (m[l.instId] ??= []).push(l);
    return m;
  }, [liqs]);
  const EMPTY = useMemo(() => [] as typeof liqs, []);

  const setDrawingsFor = useCallback((id: string) => (list: Drawing[]) => setDrawingsBy((d) => ({ ...d, [id]: list })), [setDrawingsBy]);
  const activeDrawings = drawingsBy[instId] ?? [];
  const clearDrawings = async () => {
    if (await confirm(`${instId} 드로잉 전체 삭제`, [`${activeDrawings.length}개를 삭제합니다`], { force: true })) setDrawingsBy((d) => ({ ...d, [instId]: [] }));
  };
  const tpslNote = [draft.tp.value && `TP ${draft.tp.value}${draft.tp.mode === "pct" ? "%" : ""}`, draft.sl.value && `SL ${draft.sl.value}${draft.sl.mode === "pct" ? "%" : ""}`]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className={`app ${side ? "" : "side-closed"} ${TRADING ? "" : "view-only"}`}>
      {searchOpen && (
        <SymbolSearch ids={Object.keys(instruments)} current={instId} recent={recent} onSelect={selectInst} onClose={() => setSearchOpen(false)} />
      )}
      <header>
        <strong className="logo"><LogoMark />Quant<span className="accent">Trade</span></strong>
        {TRADING && DEMO && <span className="badge">DEMO</span>}
        {!TRADING && <span className="badge">보기 전용</span>}
        <button className="symbol" title="종목 검색 ( / 또는 ⌘K )" onClick={() => setSearchOpen(true)}>
          <b>{instId.replace("-SWAP", "")}</b> <span className="muted">무기한</span>
          <kbd>/</kbd>
          <ChevronDown className="m-only muted" size={14} />
        </button>
        <MarketHeader instId={instId} ticker={ticker} events={cal.events} calLoading={cal.loading} calFilter={calFilter} onOpenCalendar={() => setSide("calendar")} />
        {notice && (
          <span className={`notice ${notice.ok ? "ok" : "err"}`} onClick={() => setNotice(null)}>
            {notice.text} <X size={12} />
          </span>
        )}
      </header>

      <nav className="rail">
        {SIDE_TABS.filter((t) => TRADING || t.id !== "bot").map((t) => (
          <button key={t.id} className={side === t.id ? "on" : ""} title={t.label} onClick={() => setSide(side === t.id ? null : t.id)}>
            <t.icon className="rail-icon" size={18} strokeWidth={1.75} />
            <span className="rail-label">{t.short}</span>
          </button>
        ))}
      </nav>

      {side && mobile && <div className="sheet-back" onClick={() => setSide(null)} />}
      {side && (
        <aside className="side panel">
          <div className="side-head">
            <span>{SIDE_TABS.find((t) => t.id === side)?.label}</span>
            <button className="ghost" title="접기" onClick={() => setSide(null)}>{mobile ? <X size={18} /> : <ChevronsLeft size={16} />}</button>
          </div>
          {side === "whale" && <WhalePanel instId={instId} inst={inst} liqs={liqs} settings={settings} setSettings={setSettings} onSelect={selectInst} />}
          {side === "calendar" && <CalendarPanel events={cal.events} loading={cal.loading} error={cal.error} filter={calFilter} setFilter={setCalFilter} now={now} />}
          {side === "top" && <TopTraderPanel instId={instId} onSelect={selectInst} />}
          {side === "market" && <MarketPanel onSelect={selectInst} />}
          {side === "tech" && <TechPanel instId={instId} frame={cells[active].bar} />}
          {TRADING && side === "bot" && <BotPanel instId={instId} />}
        </aside>
      )}

      <section className="charts panel">
        <div className="chart-toolbar">
          <div className="seg layout-seg">
            {(Object.keys(LAYOUTS) as Layout[]).map((l) => (
              <button key={l} className={layout === l ? "on" : ""} title={`차트 ${LAYOUTS[l]}개`} onClick={() => setLayout(l)}>{l}</button>
            ))}
          </div>
          <div className="seg">
            {BARS.map((b) => (
              <button key={b} className={cells[active].bar === b ? "on" : ""} onClick={() => updateCell(active, { bar: b })}>{b}</button>
            ))}
          </div>
          <IndicatorMenu
            active={indicators} setActive={setIndicators} showLiq={showLiq} setShowLiq={setShowLiq}
            showCal={showCal} setShowCal={setShowCal}
          />
          <button className={`ai-toggle ${aiDraw ? "on" : ""}`} title="AI 작도: 빗각(추세선)·평행 채널·수평 지지/저항 자동 표시" onClick={() => setAiDraw(!aiDraw)}>
            <Sparkles size={13} /> AI
          </button>
          <AlertMenu cfg={lineAlert} setCfg={setLineAlert} />
          {TRADING && <span className="muted small desk-only">Shift+클릭: 빠른 주문</span>}
        </div>
        <div className="chart-body">
          <DrawingToolbar
            tool={tool} setTool={setTool} magnet={magnet} setMagnet={setMagnet} continuous={continuous} setContinuous={setContinuous}
            hidden={hidden} setHidden={setHidden} count={activeDrawings.length} onClear={clearDrawings}
          />
          <div className={`grid g-${layout}`}>
            {cells.slice(0, count).map((c, i) => {
              const ci = instruments[c.instId];
              return (
                <div key={i} className={`cell ${i === active && count > 1 ? "active" : ""}`} onMouseDownCapture={() => i !== active && setActiveCell(i)}>
                  <div className="cell-head">
                    <b>{c.instId.replace("-SWAP", "")}</b> <span className="muted">{c.bar}</span>
                  </div>
                  <Chart
                    instId={c.instId}
                    bar={c.bar}
                    inst={ci}
                    lines={linesFor(i)}
                    indicators={indicators}
                    liq={showLiq ? liqByInst[c.instId] ?? EMPTY : null}
                    events={chartEvents}
                    drawings={drawingsBy[c.instId] ?? EMPTY_DRAWINGS}
                    hideDrawings={hidden}
                    aiDraw={aiDraw}
                    tool={i === active ? tool : "select"}
                    magnet={magnet}
                    continuous={continuous}
                    active={i === active}
                    lastRef={lastRefs[i]}
                    onDrawingsChange={setDrawingsFor(c.instId)}
                    onToolChange={setTool}
                    onLineChange={onLineChange(c.instId)}
                    onLineCancel={onLineCancel(c.instId)}
                    onShiftClick={(price, x, y) => TRADING && setQuick({ cell: i, price, x, y, last: lastRefs[i].current })}
                  >
                    {quick?.cell === i && ci && (
                      <QuickOrder
                        key={`${quick.price}${quick.x}`}
                        price={quick.price}
                        last={quick.last}
                        x={quick.x}
                        y={quick.y}
                        coin={ci.ctValCcy}
                        qty={draft.qty}
                        tpslNote={tpslNote ? `주문 패널의 ${tpslNote} 적용` : ""}
                        onSubmit={submitQuick}
                        onClose={() => setQuick(null)}
                      />
                    )}
                  </Chart>
                </div>
              );
            })}
          </div>
        </div>
      </section>


      {!TRADING ? null : inst ? (
        <OrderPanel
          inst={inst}
          lastPrice={lastPrice}
          draft={draft}
          setDraft={setDraft}
          posMode={posMode}
          mgnMode={mgnMode}
          setMgnMode={setMgnMode}
          balance={account.balance}
          positions={account.positions}
          confirmOn={settings.confirm}
          setConfirmOn={(v) => setSettings((s) => ({ ...s, confirm: v }))}
          onDone={refresh}
        />
      ) : (
        <div className="panel order"><Loading text="종목 정보 불러오는 중" /></div>
      )}

      {TRADING && <AccountPanel positions={account.positions} orders={account.orders} balance={account.balance} error={account.error} onRefresh={refresh} onSelect={selectInst} />}
    </div>
  );
}

const EMPTY_DRAWINGS: Drawing[] = [];

const MOBILE_QUERY = "(max-width: 900px)"; // globals.css의 모바일 구간과 같게
const isMobile = () => typeof window !== "undefined" && window.matchMedia(MOBILE_QUERY).matches;
function useMobile() {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(MOBILE_QUERY);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    isMobile,
    () => false,
  );
}

type SideTab = "whale" | "calendar" | "top" | "market" | "tech" | "bot";
const SIDE_TABS: { id: SideTab; icon: LucideIcon; short: string; label: string }[] = [
  { id: "whale", icon: Fish, short: "고래", label: "고래 체결 · 청산" },
  { id: "calendar", icon: CalendarDays, short: "일정", label: "경제 일정" },
  { id: "top", icon: Scale, short: "탑", label: "탑 트레이더 롱/숏" },
  { id: "market", icon: TrendingUpDown, short: "마켓", label: "급등 · 급락 · 펀딩" },
  { id: "tech", icon: Gauge, short: "기술", label: "기술적 분석" },
  { id: "bot", icon: Bot, short: "자동", label: "자동매매" },
];
