// 차트 드로잉: 데이터 모델, 좌표 변환, 그리기, 클릭 판정
export type Tool = "select" | "trend" | "hline" | "fib" | "rect" | "text" | "arrow" | "brush" | "position" | "xabcd" | "bos";
export type Pt = { t: number; p: number }; // t = 차트 시간(초), p = 가격
export type Drawing = { id: string; type: Exclude<Tool, "select">; pts: Pt[]; text?: string };

export const TOOLS: { tool: Tool; label: string; key?: string; points: number }[] = [
  { tool: "select", label: "선택", key: "v", points: 0 },
  { tool: "trend", label: "추세선", key: "l", points: 2 },
  { tool: "hline", label: "수평선", key: "h", points: 1 },
  { tool: "fib", label: "피보나치 되돌림", key: "f", points: 2 },
  { tool: "xabcd", label: "XABCD 패턴", key: "x", points: 5 },
  { tool: "bos", label: "BOS (구조 돌파)", points: 2 },
  { tool: "brush", label: "브러시", key: "b", points: 0 },
  { tool: "text", label: "텍스트", key: "t", points: 1 },
  { tool: "rect", label: "사각형", key: "r", points: 2 },
  { tool: "position", label: "포지션 (롱/숏)", key: "p", points: 2 },
  { tool: "arrow", label: "화살표", key: "a", points: 2 },
];
export const pointsOf = (t: Tool) => TOOLS.find((x) => x.tool === t)?.points ?? 0;

const COLOR: Record<Drawing["type"], string> = {
  trend: "#42a5f5",
  hline: "#f0b90b",
  fib: "#9aa4b2",
  rect: "#ab47bc",
  text: "#e6edf3",
  arrow: "#ff9800",
  brush: "#ec407a",
  position: "#26a69a",
  xabcd: "#26c6da",
  bos: "#f0b90b",
};
const FIB = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

/** 시간 ↔ 논리 인덱스(봉 번호). 마지막 봉 이후 미래 영역도 봉 간격으로 연장합니다. */
export class TimeMap {
  constructor(
    private times: number[],
    private interval: number,
  ) {}
  toLogical(t: number) {
    const ts = this.times;
    const n = ts.length;
    if (!n) return 0;
    if (t >= ts[n - 1]) return n - 1 + (t - ts[n - 1]) / this.interval;
    if (t <= ts[0]) return (t - ts[0]) / this.interval;
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (ts[mid] <= t) lo = mid;
      else hi = mid;
    }
    return lo + (t - ts[lo]) / (ts[hi] - ts[lo]);
  }
  toTime(l: number) {
    const ts = this.times;
    const n = ts.length;
    if (!n) return 0;
    if (l >= n - 1) return ts[n - 1] + (l - (n - 1)) * this.interval;
    if (l <= 0) return ts[0] + l * this.interval;
    const i = Math.floor(l);
    return ts[i] + (l - i) * (ts[i + 1] - ts[i]);
  }
}

export type View = {
  x: (t: number) => number | null;
  y: (p: number) => number | null;
  width: number; // 가격축 제외 그리기 영역
  height: number; // 메인 pane 높이
};

type XY = [number, number];
const project = (v: View, pts: Pt[]): XY[] | null => {
  const out: XY[] = [];
  for (const pt of pts) {
    const x = v.x(pt.t);
    const y = v.y(pt.p);
    if (x === null || y === null) return null;
    out.push([x, y]);
  }
  return out;
};

/** 포지션 도구: [진입, 목표(끝 시간), 손절] */
export function positionPoints(a: Pt, b: Pt): Pt[] {
  return [a, b, { t: b.t, p: a.p - (b.p - a.p) }];
}

export function draw(ctx: CanvasRenderingContext2D, v: View, d: Drawing, selected: boolean, fmt: (p: number) => string) {
  const xy = project(v, d.pts);
  if (!xy || !xy.length) return;
  const color = COLOR[d.type];
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = selected ? 2 : 1.5;
  ctx.font = "11px sans-serif";
  const line = (a: XY, b: XY) => {
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
  };

  switch (d.type) {
    case "trend":
      if (xy[1]) line(xy[0], xy[1]);
      break;
    case "hline":
      line([0, xy[0][1]], [v.width, xy[0][1]]);
      ctx.fillText(fmt(d.pts[0].p), 4, xy[0][1] - 4);
      break;
    case "arrow": {
      if (!xy[1]) break;
      const [a, b] = xy;
      line(a, b);
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      ctx.beginPath();
      ctx.moveTo(b[0], b[1]);
      ctx.lineTo(b[0] - 10 * Math.cos(ang - 0.4), b[1] - 10 * Math.sin(ang - 0.4));
      ctx.lineTo(b[0] - 10 * Math.cos(ang + 0.4), b[1] - 10 * Math.sin(ang + 0.4));
      ctx.closePath();
      ctx.fill();
      break;
    }
    case "rect": {
      if (!xy[1]) break;
      const [a, b] = xy;
      ctx.globalAlpha = 0.15;
      ctx.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
      ctx.globalAlpha = 1;
      ctx.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
      break;
    }
    case "fib": {
      if (!xy[1]) break;
      const [p0, p1] = d.pts;
      const x0 = Math.min(xy[0][0], xy[1][0]);
      const x1 = Math.max(xy[0][0], xy[1][0]);
      ctx.setLineDash([4, 3]);
      line(xy[0], xy[1]);
      ctx.setLineDash([]);
      for (const lv of FIB) {
        const price = p1.p + (p0.p - p1.p) * lv;
        const y = v.y(price);
        if (y === null) continue;
        line([x0, y], [x1, y]);
        ctx.fillText(`${lv} (${fmt(price)})`, x0 + 2, y - 3);
      }
      break;
    }
    case "text":
      ctx.font = "13px sans-serif";
      ctx.fillText(d.text || "텍스트", xy[0][0], xy[0][1]);
      break;
    case "brush":
      ctx.beginPath();
      xy.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
      break;
    case "bos": {
      if (!xy[1]) break;
      const y = xy[0][1];
      ctx.setLineDash([5, 4]);
      line([xy[0][0], y], [xy[1][0], y]);
      ctx.setLineDash([]);
      ctx.fillText("BOS", (xy[0][0] + xy[1][0]) / 2 - 12, y - 4);
      break;
    }
    case "position": {
      if (xy.length < 3) break;
      const [e, tp, sl] = xy;
      const x0 = Math.min(e[0], tp[0]);
      const w = Math.abs(tp[0] - e[0]);
      ctx.globalAlpha = 0.18;
      ctx.fillStyle = "#26a69a";
      ctx.fillRect(x0, Math.min(e[1], tp[1]), w, Math.abs(tp[1] - e[1]));
      ctx.fillStyle = "#ef5350";
      ctx.fillRect(x0, Math.min(e[1], sl[1]), w, Math.abs(sl[1] - e[1]));
      ctx.globalAlpha = 1;
      ctx.strokeStyle = "#c9d1d9";
      line([x0, e[1]], [x0 + w, e[1]]);
      const [pe, pt, ps] = d.pts.map((x) => x.p);
      const long = pt > pe;
      const rr = Math.abs(pt - pe) / Math.abs(pe - ps || 1);
      ctx.fillStyle = "#e6edf3";
      ctx.fillText(
        `${long ? "롱" : "숏"} ${fmt(pe)} · TP ${(((pt - pe) / pe) * 100).toFixed(2)}% · SL ${(((ps - pe) / pe) * 100).toFixed(2)}% · R:R ${rr.toFixed(2)}`,
        x0 + 4,
        e[1] - 4,
      );
      break;
    }
    case "xabcd": {
      const labels = ["X", "A", "B", "C", "D"];
      ctx.globalAlpha = 0.12;
      for (const tri of [[0, 1, 2], [2, 3, 4]]) {
        if (!xy[tri[2]]) continue;
        ctx.beginPath();
        tri.forEach((k, i) => (i ? ctx.lineTo(...xy[k]) : ctx.moveTo(...xy[k])));
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      for (let i = 1; i < xy.length; i++) line(xy[i - 1], xy[i]);
      xy.forEach(([x, y], i) => ctx.fillText(labels[i], x + 4, y - 4));
      const P = d.pts.map((x) => x.p);
      const ratio = (a: number, b: number) => (b === 0 ? "-" : Math.abs(a / b).toFixed(3));
      const r: string[] = [];
      if (P.length >= 3) r.push(`AB/XA ${ratio(P[2] - P[1], P[1] - P[0])}`);
      if (P.length >= 4) r.push(`BC/AB ${ratio(P[3] - P[2], P[2] - P[1])}`);
      if (P.length >= 5) r.push(`CD/BC ${ratio(P[4] - P[3], P[3] - P[2])}`, `AD/XA ${ratio(P[4] - P[1], P[1] - P[0])}`);
      if (r.length) ctx.fillText(r.join(" · "), xy[xy.length - 1][0] + 8, xy[xy.length - 1][1] + 14);
      break;
    }
  }

  if (selected && d.type !== "brush") {
    ctx.fillStyle = "#0f1115";
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.5;
    for (const [x, y] of xy) {
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}

function distToSeg(px: number, py: number, a: XY, b: XY) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / len)) : 0;
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
}

/** 클릭 판정: 손잡이(점) 번호, 또는 "body", 또는 null */
export function hitTest(v: View, d: Drawing, x: number, y: number): number | "body" | null {
  const xy = project(v, d.pts);
  if (!xy) return null;
  if (d.type !== "brush") {
    for (let i = 0; i < xy.length; i++) if (Math.hypot(x - xy[i][0], y - xy[i][1]) < 7) return i;
  }
  const near = (a: XY, b: XY) => distToSeg(x, y, a, b) < 6;
  const inBox = (a: XY, b: XY) =>
    x >= Math.min(a[0], b[0]) && x <= Math.max(a[0], b[0]) && y >= Math.min(a[1], b[1]) && y <= Math.max(a[1], b[1]);
  switch (d.type) {
    case "hline":
      return Math.abs(y - xy[0][1]) < 6 ? "body" : null;
    case "text":
      return x >= xy[0][0] - 4 && x <= xy[0][0] + 8 * (d.text?.length ?? 4) + 8 && y >= xy[0][1] - 16 && y <= xy[0][1] + 4
        ? "body"
        : null;
    case "rect":
    case "fib":
      return xy[1] && inBox(xy[0], xy[1]) ? "body" : null;
    case "position":
      return xy.length === 3 && (inBox(xy[0], xy[1]) || inBox(xy[0], xy[2])) ? "body" : null;
    case "bos":
      return xy[1] && near([xy[0][0], xy[0][1]], [xy[1][0], xy[0][1]]) ? "body" : null;
    default:
      for (let i = 1; i < xy.length; i++) if (near(xy[i - 1], xy[i])) return "body";
      return null;
  }
}

/** 손잡이를 끌었을 때 점 갱신(포지션 도구는 점끼리 연동) */
export function movePoint(d: Drawing, idx: number, pt: Pt): Pt[] {
  const pts = d.pts.map((x) => ({ ...x }));
  if (d.type === "position") {
    if (idx === 0) {
      const dp = pt.p - pts[0].p;
      pts[0] = pt;
      pts[1].p += dp;
      pts[2].p += dp;
    } else if (idx === 1) {
      pts[1] = pt;
      pts[2].t = pt.t;
    } else pts[2].p = pt.p;
    return pts;
  }
  pts[idx] = pt;
  return pts;
}
