"use client";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { X } from "lucide-react";
import { Loading } from "@/components/Loading";
import {
  createChart,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  LineStyle,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type Logical,
  type SeriesType,
  type UTCTimestamp,
} from "lightweight-charts";
import { okx, decimals, roundTo, type Instrument } from "@/lib/api";
import { businessSocket } from "@/lib/okx-ws";
import { INDICATORS, type ActiveIndicator, type Bar } from "@/lib/indicators";
import { analyze, type AutoLine } from "@/lib/autodraw";
import { draw, hitTest, movePoint, pointsOf, positionPoints, TimeMap, type Drawing, type Pt, type Tool, type View } from "@/lib/drawings";

export type ChartLine = {
  id: string;
  price: number;
  color: string;
  title: string;
  draggable?: boolean;
  dashed?: boolean;
  /** 왼쪽에 × 버튼이 달린 태그를 띄웁니다(미체결 주문). */
  cancelable?: boolean;
};
export type LiqEvent = { instId: string; ts: number; side: "long" | "short"; usd: number; px: number };

export const BAR_SECONDS: Record<string, number> = {
  "1m": 60, "3m": 180, "5m": 300, "15m": 900, "30m": 1800, "1H": 3600, "2H": 7200, "4H": 14400, "1D": 86400, "1W": 604800, "1M": 2592000,
};
export const TZ = -new Date().getTimezoneOffset() * 60; // 차트는 로컬 시간으로 표시

type Props = {
  instId: string;
  bar: string;
  inst?: Instrument;
  lines: ChartLine[];
  indicators: ActiveIndicator[];
  liq: LiqEvent[] | null; // null이면 청산 막대 숨김(거래량 표시)
  events: { t: number; label: string }[]; // 경제 일정(차트 시간, 초)
  drawings: Drawing[];
  hideDrawings: boolean;
  aiDraw: boolean; // AI 작도: 빗각·채널·수평 지지/저항 자동 표시
  tool: Tool;
  magnet: boolean;
  continuous: boolean;
  active: boolean;
  lastRef: RefObject<number>;
  onDrawingsChange: (list: Drawing[]) => void;
  onToolChange: (t: Tool) => void;
  onLineChange: (id: string, price: string, done: boolean) => void;
  onLineCancel: (id: string) => void;
  onShiftClick: (price: string, x: number, y: number) => void;
  children?: ReactNode;
};

const toBar = (k: string[]): Bar => ({
  time: Number(k[0]) / 1000 + TZ,
  open: +k[1],
  high: +k[2],
  low: +k[3],
  close: +k[4],
  volume: +k[5],
});
const volColor = (b: Bar) => (b.close >= b.open ? "rgba(38,166,154,0.4)" : "rgba(239,83,80,0.4)");
const uid = () => Math.random().toString(36).slice(2, 10);

export default function Chart(props: Props) {
  const { instId, bar, inst, lines, indicators, liq, drawings, tool, active, lastRef } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const loadKey = `${props.instId}|${props.bar}`;
  const [loaded, setLoaded] = useState<{ key: string; error?: string } | null>(null);
  const flashRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const liqRef = useRef<ISeriesApi<"Histogram">[]>([]);
  const barsRef = useRef<Bar[]>([]);
  const timeMapRef = useRef(new TimeMap([], 60));
  const indSeries = useRef<{ id: string; outputs: Map<string, ISeriesApi<SeriesType>> }[]>([]);
  const recalcRef = useRef<() => void>(() => {});
  const priceLines = useRef(new Map<string, IPriceLine>());
  const tagRefs = useRef(new Map<string, HTMLDivElement>());
  const [textInput, setTextInput] = useState<{ x: number; y: number; pt: Pt } | null>(null);
  const aiRef = useRef<{ key: string; lines: AutoLine[] }>({ key: "", lines: [] });
  const [aiCount, setAiCount] = useState(0);

  // 핸들러에서 최신 props를 읽기 위한 ref
  const P = useRef(props);
  useEffect(() => {
    P.current = props;
  });

  // 드로잉 편집 상태(렌더 루프가 읽음)
  const ed = useRef({
    selected: null as string | null,
    progress: null as { type: Drawing["type"]; pts: Pt[] } | null,
    hover: null as Pt | null,
    live: null as Drawing | null, // 드래그 중인 드로잉
    lineDrag: null as { id: string; price: string } | null,
    move: null as { id: string; handle: number | "body"; l0: number; p0: number; orig: Drawing } | null,
    brushing: false,
  });

  // ── 차트 생성 + 마우스 처리 ───────────────────────────────
  useEffect(() => {
    const host = hostRef.current!;
    const root = rootRef.current!;
    const chart = createChart(host, {
      autoSize: true,
      layout: { background: { color: "#0f1115" }, textColor: "#9aa4b2", panes: { separatorColor: "#262b36" } },
      grid: { vertLines: { color: "#1b1f27" }, horzLines: { color: "#1b1f27" } },
      timeScale: { timeVisible: true, secondsVisible: false, borderColor: "#262b36", rightOffset: 8 },
      rightPriceScale: { borderColor: "#262b36" },
    });
    const candles = chart.addSeries(CandlestickSeries, {
      upColor: "#26a69a", downColor: "#ef5350", borderVisible: false, wickUpColor: "#26a69a", wickDownColor: "#ef5350",
    });
    const vol = chart.addSeries(HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
    const liqOpts = { priceScaleId: "liq", priceFormat: { type: "volume" as const }, lastValueVisible: false, priceLineVisible: false, visible: false };
    const liqUp = chart.addSeries(HistogramSeries, { ...liqOpts, color: "rgba(38,166,154,0.8)" });
    const liqDown = chart.addSeries(HistogramSeries, { ...liqOpts, color: "rgba(239,83,80,0.8)" });
    chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    chart.priceScale("liq").applyOptions({ scaleMargins: { top: 0.72, bottom: 0.02 } });
    chartRef.current = chart;
    candleRef.current = candles;
    volRef.current = vol;
    liqRef.current = [liqUp, liqDown];

    const ts = chart.timeScale();
    const view = (): View => ({
      // logicalToCoordinate는 소수 logical에서 0을 돌려줄 때가 있어 양옆 정수 사이를 직접 보간합니다.
      x: (t) => {
        const l = timeMapRef.current.toLogical(t);
        const i = Math.floor(l);
        const x0 = ts.logicalToCoordinate(i as Logical);
        if (x0 === null || l === i) return x0;
        const x1 = ts.logicalToCoordinate((i + 1) as Logical);
        return x1 === null ? x0 : x0 + (x1 - x0) * (l - i);
      },
      y: (p) => candles.priceToCoordinate(p),
      width: ts.width(),
      height: chart.panes()[0]?.getHeight() ?? 0,
    });
    const local = (e: MouseEvent) => {
      const r = host.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const tick = () => P.current.inst?.tickSz ?? "0.01";
    const ptAt = (x: number, y: number): Pt | null => {
      const l = ts.coordinateToLogical(x);
      let p: number | null = candles.coordinateToPrice(y);
      if (l === null || p === null) return null;
      if (P.current.magnet) {
        const b = barsRef.current[Math.round(l)];
        if (b) p = [b.open, b.high, b.low, b.close].reduce((a, c) => (Math.abs((candles.priceToCoordinate(c) ?? 1e9) - y) < Math.abs((candles.priceToCoordinate(a) ?? 1e9) - y) ? c : a));
      }
      return { t: timeMapRef.current.toTime(l), p };
    };
    const allDrawings = () => P.current.drawings;
    const hitLine = (y: number) =>
      P.current.lines.find((l) => {
        const ly = candles.priceToCoordinate(l.price);
        return l.draggable && ly !== null && Math.abs(ly - y) < 6;
      });
    const hitDrawing = (x: number, y: number) => {
      if (P.current.hideDrawings) return null;
      const v = view();
      const list = allDrawings();
      for (let i = list.length - 1; i >= 0; i--) {
        const h = hitTest(v, list[i], x, y);
        if (h !== null) return { d: list[i], h };
      }
      return null;
    };
    const finish = (d: Drawing) => {
      P.current.onDrawingsChange([...allDrawings(), d]);
      ed.current.progress = null;
      ed.current.selected = d.id;
      if (!P.current.continuous) P.current.onToolChange("select");
    };
    const stop = (e: MouseEvent) => {
      e.stopPropagation();
      e.preventDefault();
    };

    const onDown = (e: MouseEvent) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest("[data-ui]")) return;
      const { x, y } = local(e);
      const v = view();
      if (x > v.width || y > v.height) return; // 가격축, 하단 지표 pane은 차트에 맡김
      const s = ed.current;
      const t = P.current.tool;

      if (t !== "select") {
        stop(e);
        const pt = ptAt(x, y);
        if (!pt) return;
        if (t === "text") {
          setTextInput({ x, y, pt });
          return;
        }
        if (t === "brush") {
          s.progress = { type: "brush", pts: [pt] };
          s.brushing = true;
          return;
        }
        const need = pointsOf(t);
        const pts = [...(s.progress?.type === t ? s.progress.pts : []), pt];
        if (pts.length >= need) finish({ id: uid(), type: t, pts: t === "position" ? positionPoints(pts[0], pts[1]) : pts });
        else s.progress = { type: t, pts };
        return;
      }
      if (e.shiftKey) {
        stop(e);
        const p = candles.coordinateToPrice(y);
        if (p !== null) P.current.onShiftClick(roundTo(p, tick()), x, y);
        return;
      }
      const line = hitLine(y);
      if (line) {
        stop(e);
        s.lineDrag = { id: line.id, price: String(line.price) };
        return;
      }
      const hit = hitDrawing(x, y);
      if (hit) {
        stop(e);
        s.selected = hit.d.id;
        const l = ts.coordinateToLogical(x) ?? 0;
        const p = candles.coordinateToPrice(y) ?? 0;
        s.move = { id: hit.d.id, handle: hit.h, l0: l, p0: p, orig: hit.d };
        return;
      }
      s.selected = null;
    };

    const onMove = (e: MouseEvent) => {
      const { x, y } = local(e);
      const s = ed.current;
      if (s.lineDrag) {
        const p = candles.coordinateToPrice(y);
        if (p === null) return;
        s.lineDrag.price = roundTo(p, tick());
        priceLines.current.get(s.lineDrag.id)?.applyOptions({ price: +s.lineDrag.price });
        P.current.onLineChange(s.lineDrag.id, s.lineDrag.price, false);
        return;
      }
      if (s.brushing && s.progress) {
        const pt = ptAt(x, y);
        if (pt) s.progress.pts.push(pt);
        return;
      }
      if (s.move) {
        const m = s.move;
        if (m.handle === "body") {
          const dl = (ts.coordinateToLogical(x) ?? m.l0) - m.l0;
          const dp = (candles.coordinateToPrice(y) ?? m.p0) - m.p0;
          const tm = timeMapRef.current;
          s.live = { ...m.orig, pts: m.orig.pts.map((pt) => ({ t: tm.toTime(tm.toLogical(pt.t) + dl), p: pt.p + dp })) };
        } else {
          const pt = ptAt(x, y);
          if (pt) s.live = { ...m.orig, pts: movePoint(m.orig, m.handle, pt) };
        }
        return;
      }
      if (!(e.target instanceof Node) || !root.contains(e.target)) return;
      s.hover = P.current.tool !== "select" ? ptAt(x, y) : null;
      const v = view();
      const inside = x <= v.width && y <= v.height;
      host.style.cursor = !inside
        ? ""
        : P.current.tool !== "select"
          ? "crosshair"
          : hitLine(y)
            ? "ns-resize"
            : hitDrawing(x, y)
              ? "move"
              : "";
    };

    const onUp = () => {
      const s = ed.current;
      if (s.lineDrag) {
        const d = s.lineDrag;
        s.lineDrag = null;
        P.current.onLineChange(d.id, d.price, true);
      }
      if (s.brushing && s.progress) {
        s.brushing = false;
        if (s.progress.pts.length > 1) finish({ id: uid(), type: "brush", pts: s.progress.pts });
        s.progress = null;
      }
      if (s.move) {
        if (s.live) P.current.onDrawingsChange(allDrawings().map((d) => (d.id === s.live!.id ? s.live! : d)));
        s.move = null;
        s.live = null;
      }
    };

    root.addEventListener("mousedown", onDown, true);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);

    // 렌더 루프: 드로잉 캔버스 + 주문 태그 위치
    let raf = 0;
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const dpr = window.devicePixelRatio || 1;
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (!barsRef.current.length) return;
      const v = view();
      const dp = decimals(P.current.inst?.tickSz ?? "0.01");
      const fmt = (p: number) => p.toFixed(dp);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, v.width, v.height);
      ctx.clip();
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = "rgba(255,152,0,.55)";
      ctx.fillStyle = "rgba(255,152,0,.9)";
      ctx.font = "10px sans-serif";
      // 같은 봉(가까운 x)에 몰린 일정은 선 하나로 묶고, 이름이 겹치면 이름은 생략합니다.
      const groups: { x: number; labels: string[] }[] = [];
      for (const ev of P.current.events) {
        const x = v.x(ev.t);
        if (x === null || x < 0 || x > v.width) continue;
        const g = groups[groups.length - 1];
        if (g && Math.abs(x - g.x) < 6) g.labels.push(ev.label);
        else groups.push({ x, labels: [ev.label] });
      }
      let labelEnd = -Infinity;
      for (const g of groups) {
        ctx.beginPath();
        ctx.moveTo(g.x, 0);
        ctx.lineTo(g.x, v.height);
        ctx.stroke();
        const text = g.labels.length > 1 ? `${g.labels[0]} 외 ${g.labels.length - 1}건` : g.labels[0];
        if (g.x + 3 > labelEnd + 6) {
          ctx.fillText(text, g.x + 3, 12);
          labelEnd = g.x + 3 + ctx.measureText(text).width;
        }
      }
      ctx.setLineDash([]);
      if (P.current.aiDraw) {
        // 새 봉이 생길 때만 다시 분석
        const bars = barsRef.current;
        const key = `${bars.length}|${bars[bars.length - 1].time}`;
        if (aiRef.current.key !== key) {
          aiRef.current = { key, lines: analyze(bars) };
          setAiCount(aiRef.current.lines.length);
        }
        drawAi(ctx, v, aiRef.current.lines);
      }
      const s = ed.current;
      if (!P.current.hideDrawings) {
        for (const d of P.current.drawings) {
          const dd = s.live?.id === d.id ? s.live : d;
          draw(ctx, v, dd, s.selected === d.id, fmt);
        }
      }
      if (s.progress) {
        const pts = s.brushing || !s.hover ? s.progress.pts : [...s.progress.pts, s.hover];
        const type = s.progress.type;
        draw(ctx, v, { id: "_", type, pts: type === "position" && pts.length === 2 ? positionPoints(pts[0], pts[1]) : pts }, true, fmt);
      }
      ctx.restore();
      for (const [id, el] of tagRefs.current) {
        const l = P.current.lines.find((x) => x.id === id);
        const price = s.lineDrag?.id === id ? +s.lineDrag.price : l?.price;
        const y = price === undefined ? null : candles.priceToCoordinate(price);
        el.style.display = y === null || y < 0 || y > v.height ? "none" : "flex";
        if (y !== null) el.style.top = `${y - 9}px`;
      }
    };
    raf = requestAnimationFrame(frame);

    const lineMap = priceLines.current;
    return () => {
      cancelAnimationFrame(raf);
      root.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      lineMap.clear();
      indSeries.current = [];
      chart.remove();
    };
  }, []);

  // ── 키보드: Esc(그리기 취소), Delete(선택 삭제) ─────────────
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select")) return;
      const s = ed.current;
      if (e.key === "Escape") {
        s.progress = null;
        s.selected = null;
        P.current.onToolChange("select");
      } else if ((e.key === "Delete" || e.key === "Backspace") && s.selected) {
        const id = s.selected;
        s.selected = null;
        P.current.onDrawingsChange(P.current.drawings.filter((d) => d.id !== id));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active]);

  // 도구를 바꾸면 진행 중이던 그리기 취소
  useEffect(() => {
    ed.current.progress = null;
  }, [tool]);

  // ── 가격 소수점 ─────────────────────────────────────────
  useEffect(() => {
    if (inst) candleRef.current?.applyOptions({ priceFormat: { type: "price", precision: decimals(inst.tickSz), minMove: Number(inst.tickSz) } });
  }, [inst]);

  // ── 지표 시리즈 생성(목록이 바뀔 때만) ───────────────────────
  useEffect(() => {
    const chart = chartRef.current!;
    for (const s of indSeries.current) for (const series of s.outputs.values()) chart.removeSeries(series);
    indSeries.current = [];
    for (let i = chart.panes().length - 1; i > 0; i--) chart.removePane(i);

    let pane = 0;
    for (const ind of indicators) {
      const def = INDICATORS.find((d) => d.id === ind.id);
      if (!def) continue;
      const paneIndex = def.pane === "main" ? 0 : ++pane;
      const outputs = new Map<string, ISeriesApi<SeriesType>>();
      for (const o of def.outputs) {
        const common = { color: o.color, lastValueVisible: false, priceLineVisible: false };
        const series =
          o.kind === "hist"
            ? chart.addSeries(HistogramSeries, common, paneIndex)
            : chart.addSeries(LineSeries, { ...common, lineWidth: 1, crosshairMarkerVisible: false, ...(ind.id === "sar" && { lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 1.5 }) }, paneIndex);
        outputs.set(o.key, series);
      }
      indSeries.current.push({ id: ind.id, outputs });
      if (paneIndex > 0) chart.panes()[paneIndex]?.setStretchFactor(0.35);
    }
    recalcRef.current();
  }, [indicators]);

  // ── 지표 계산(데이터가 바뀌면 최대 0.5초에 한 번) ─────────────
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pending = false;
    const run = () => {
      const bars = barsRef.current;
      const interval = BAR_SECONDS[P.current.bar] ?? 60;
      for (const s of indSeries.current) {
        const ind = P.current.indicators.find((x) => x.id === s.id);
        const def = INDICATORS.find((d) => d.id === s.id);
        if (!ind || !def) continue;
        const out = def.compute(bars, ind.params, interval);
        for (const [key, series] of s.outputs) {
          series.setData((out[key] ?? []).map((pt) => ({ ...pt, time: pt.time as UTCTimestamp })));
        }
      }
    };
    recalcRef.current = () => {
      if (timer) {
        pending = true;
        return;
      }
      run();
      timer = setTimeout(function next() {
        timer = undefined;
        if (pending) {
          pending = false;
          run();
          timer = setTimeout(next, 500);
        }
      }, 500);
    };
    return () => clearTimeout(timer);
  }, []);

  // ── 캔들: REST 600개 + WebSocket, 왼쪽 끝으로 스크롤하면 과거 캔들 추가 ──
  useEffect(() => {
    let alive = true;
    const key = `${instId}|${bar}`;
    const candles = candleRef.current!;
    const vol = volRef.current!;
    candles.setData([]);
    vol.setData([]);
    barsRef.current = [];
    let ready = false;
    const queued: string[][] = [];
    const interval = BAR_SECONDS[bar] ?? 60;

    const apply = (b: Bar) => {
      const bars = barsRef.current;
      const last = bars[bars.length - 1];
      if (last && b.time < last.time) return;
      if (last && b.time === last.time) bars[bars.length - 1] = b;
      else {
        bars.push(b);
        timeMapRef.current = new TimeMap(bars.map((x) => x.time), interval);
      }
      candles.update({ ...b, time: b.time as UTCTimestamp });
      vol.update({ time: b.time as UTCTimestamp, value: b.volume, color: volColor(b) });
      // 실시간 가격이 오르면 아래에서 초록, 내리면 위에서 빨강 그라데이션이 잠깐 번집니다.
      const prev = lastRef.current;
      const el = flashRef.current;
      if (el && prev !== null && prev !== undefined && b.close !== prev) {
        el.className = "chart-flash";
        void el.offsetWidth; // 애니메이션 재시작
        el.className = `chart-flash ${b.close > prev ? "up" : "down"}`;
      }
      lastRef.current = b.close;
      recalcRef.current();
    };

    (async () => {
      const first: string[][] = await okx("GET", `/api/v5/market/candles?instId=${instId}&bar=${bar}&limit=300`);
      const oldest = first.at(-1)?.[0];
      const more: string[][] = oldest
        ? await okx("GET", `/api/v5/market/candles?instId=${instId}&bar=${bar}&limit=300&after=${oldest}`).catch(() => [])
        : [];
      if (!alive) return;
      const bars = [...first, ...more].reverse().map(toBar);
      barsRef.current = bars;
      timeMapRef.current = new TimeMap(bars.map((b) => b.time), interval);
      candles.setData(bars.map((b) => ({ ...b, time: b.time as UTCTimestamp })));
      vol.setData(bars.map((b) => ({ time: b.time as UTCTimestamp, value: b.volume, color: volColor(b) })));
      if (bars.length) lastRef.current = bars[bars.length - 1].close;
      ready = true;
      queued.map(toBar).forEach(apply);
      recalcRef.current();
      setLoaded({ key });
      // 안드로이드 앱이면 첫 차트를 그렸다고 알려 스플래시를 걷어 냄
      (window as { QuantAndroid?: { ready?: () => void } }).QuantAndroid?.ready?.();
    })().catch((e) => {
      console.error("candles", e);
      if (alive) setLoaded({ key, error: (e as Error).message });
    });

    // /market/candles는 최근 구간만 주므로 더 과거는 history-candles로 받습니다.
    let loading = false;
    let exhausted = false;
    const chart = chartRef.current!;
    const loadOlder = async () => {
      const bars = barsRef.current;
      if (loading || exhausted || !ready || !bars.length) return;
      loading = true;
      try {
        const rows: string[][] = await okx("GET", `/api/v5/market/history-candles?instId=${instId}&bar=${bar}&limit=100&after=${bars[0].time * 1000}`);
        if (!alive) return;
        const older = rows.reverse().map(toBar).filter((b) => b.time < bars[0].time);
        if (!older.length) {
          exhausted = true;
          return;
        }
        const range = chart.timeScale().getVisibleLogicalRange();
        const all = [...older, ...barsRef.current];
        barsRef.current = all;
        timeMapRef.current = new TimeMap(all.map((b) => b.time), interval);
        candles.setData(all.map((b) => ({ ...b, time: b.time as UTCTimestamp })));
        vol.setData(all.map((b) => ({ time: b.time as UTCTimestamp, value: b.volume, color: volColor(b) })));
        // 데이터 앞에 붙인 만큼 보이는 구간을 옮겨 화면이 튀지 않게
        if (range) chart.timeScale().setVisibleLogicalRange({ from: range.from + older.length, to: range.to + older.length });
        recalcRef.current();
      } catch (e) {
        console.error("history-candles", e);
      } finally {
        loading = false;
      }
    };
    const onRange = (r: { from: number; to: number } | null) => {
      if (r && r.from < 20) void loadOlder();
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(onRange);

    const unsub = businessSocket().subscribe({ channel: `candle${bar}`, instId }, (msg) => {
      for (const k of msg.data as string[][]) {
        if (!ready) queued.push(k);
        else apply(toBar(k));
      }
    });
    return () => {
      alive = false;
      unsub();
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRange);
    };
  }, [instId, bar, lastRef]);

  // ── 청산 막대: 봉마다 롱 청산(아래)·숏 청산(위) 합계 ───────────
  useEffect(() => {
    const [liqUp, liqDown] = liqRef.current;
    volRef.current!.applyOptions({ visible: liq === null });
    liqUp.applyOptions({ visible: liq !== null });
    liqDown.applyOptions({ visible: liq !== null });
    if (!liq) return;
    const update = () => {
      const bars = barsRef.current;
      if (!bars.length) return;
      const sums = new Map<number, { up: number; down: number }>();
      for (const ev of liq) {
        const t = ev.ts / 1000 + TZ;
        let lo = 0;
        let hi = bars.length - 1;
        if (t < bars[0].time) continue;
        while (lo < hi) {
          const mid = (lo + hi + 1) >> 1;
          if (bars[mid].time <= t) lo = mid;
          else hi = mid - 1;
        }
        const key = bars[lo].time;
        const s = sums.get(key) ?? { up: 0, down: 0 };
        if (ev.side === "short") s.up += ev.usd;
        else s.down += ev.usd;
        sums.set(key, s);
      }
      const sorted = [...sums].sort((a, b) => a[0] - b[0]);
      liqUp.setData(sorted.filter(([, s]) => s.up).map(([time, s]) => ({ time: time as UTCTimestamp, value: s.up })));
      liqDown.setData(sorted.filter(([, s]) => s.down).map(([time, s]) => ({ time: time as UTCTimestamp, value: -s.down })));
    };
    update();
    const timer = setInterval(update, 2000); // 캔들이 늦게 로드돼도 반영
    return () => clearInterval(timer);
  }, [liq, instId, bar]);

  // ── 가격선 동기화 ───────────────────────────────────────
  useEffect(() => {
    const series = candleRef.current;
    if (!series) return;
    const map = priceLines.current;
    const ids = new Set(lines.map((l) => l.id));
    for (const [id, pl] of map) {
      if (!ids.has(id)) {
        series.removePriceLine(pl);
        map.delete(id);
      }
    }
    const drag = ed.current.lineDrag;
    for (const l of lines) {
      const opts = {
        price: drag?.id === l.id ? +drag.price : l.price,
        color: l.color,
        title: l.cancelable ? "" : l.title,
        lineWidth: 1 as const,
        lineStyle: l.dashed ? LineStyle.Dashed : LineStyle.Solid,
        axisLabelVisible: true,
      };
      const existing = map.get(l.id);
      if (existing) existing.applyOptions(opts);
      else map.set(l.id, series.createPriceLine(opts));
    }
  }, [lines]);

  const commitText = (value: string) => {
    if (textInput && value.trim()) {
      const d: Drawing = { id: uid(), type: "text", pts: [textInput.pt], text: value.trim() };
      props.onDrawingsChange([...drawings, d]);
      if (!props.continuous) props.onToolChange("select");
    }
    setTextInput(null);
  };

  return (
    <div ref={rootRef} className="chart-root">
      <div ref={hostRef} className="chart-host" />
      <div ref={flashRef} className="chart-flash" />
      {loaded?.key !== loadKey ? (
        <div className="chart-loading"><Loading text="캔들 불러오는 중" /></div>
      ) : loaded.error ? (
        <div className="chart-loading down small">캔들을 불러오지 못했습니다: {loaded.error}</div>
      ) : null}
      <canvas ref={canvasRef} className="chart-draw" />
      {lines
        .filter((l) => l.cancelable)
        .map((l) => (
          <div
            key={l.id}
            data-ui
            className="line-tag"
            style={{ borderColor: l.color, color: l.color }}
            ref={(el) => {
              if (el) tagRefs.current.set(l.id, el);
              else tagRefs.current.delete(l.id);
            }}
          >
            <span>{l.title}</span>
            <button title="주문 취소" onClick={() => props.onLineCancel(l.id)}><X size={12} /></button>
          </div>
        ))}
      {textInput && (
        <input
          data-ui
          autoFocus
          className="text-input"
          style={{ left: textInput.x, top: textInput.y - 12 }}
          placeholder="텍스트 입력 후 Enter"
          onKeyDown={(e) => {
            if (e.key === "Enter") commitText(e.currentTarget.value);
            if (e.key === "Escape") setTextInput(null);
          }}
          onBlur={(e) => commitText(e.currentTarget.value)}
        />
      )}
      {props.aiDraw && (
        <div data-ui className="ai-badge">
          <span>AI 작도 · {aiCount ? `선 ${aiCount}개` : "그릴 선 없음"}</span>
          {aiCount > 0 && (
            <button
              title="지금 보이는 AI 선을 내 드로잉으로 복사(편집·저장 가능)"
              onClick={() => props.onDrawingsChange([...drawings, ...aiRef.current.lines.map(toDrawing)])}
            >
              내 드로잉으로
            </button>
          )}
        </div>
      )}
      {props.children}
    </div>
  );
}

const AI_COLOR: Record<AutoLine["kind"], string> = {
  trendUp: "#26c6da",
  trendDown: "#ff7043",
  channel: "rgba(186,104,200,.85)",
  support: "rgba(38,166,154,.9)",
  resistance: "rgba(239,83,80,.9)",
};

/** AI 선: 점선, 오른쪽 끝까지 연장, 끝에 이름 */
function drawAi(ctx: CanvasRenderingContext2D, v: View, lines: AutoLine[]) {
  ctx.save();
  ctx.lineWidth = 1.5;
  ctx.font = "10px sans-serif";
  for (const l of lines) {
    const xa = v.x(l.a.t);
    const ya = v.y(l.a.p);
    const xb = v.x(l.b.t);
    const yb = v.y(l.b.p);
    if (xa === null || ya === null || xb === null || yb === null || xb === xa && l.a.p !== l.b.p) continue;
    const slope = xb === xa ? 0 : (yb - ya) / (xb - xa);
    const xe = v.width;
    const ye = ya + slope * (xe - xa);
    ctx.strokeStyle = ctx.fillStyle = AI_COLOR[l.kind];
    ctx.setLineDash(l.kind === "channel" ? [2, 4] : [6, 4]);
    ctx.beginPath();
    ctx.moveTo(xa, ya);
    ctx.lineTo(xe, ye);
    ctx.stroke();
    // 이름은 화면 오른쪽 안쪽, 선 바로 위
    const lx = Math.max(xa, v.width - ctx.measureText(l.label).width - 70);
    const ly = ya + slope * (lx - xa) - 4;
    if (ly > 10 && ly < v.height - 2) ctx.fillText(l.label, lx, ly);
  }
  ctx.restore();
}

const toDrawing = (l: AutoLine): Drawing => ({
  id: Math.random().toString(36).slice(2, 10),
  ...(l.kind === "support" || l.kind === "resistance" ? { type: "hline", pts: [l.a] } : { type: "trend", pts: [l.a, l.b] }),
});
