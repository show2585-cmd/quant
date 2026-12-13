"use client";
import { useEffect, useState } from "react";
import { TOOLS, type Tool } from "@/lib/drawings";
import { INDICATORS, defaultParams, type ActiveIndicator } from "@/lib/indicators";
import { ALERT_FRAMES, notifySupported, requestNotifyPermission, type AlertFrame, type LineAlertConfig } from "@/lib/useLineAlerts";
import { Activity, Bell, BellRing, Brush, ChevronsUpDown, Eye, EyeOff, InfinityIcon, Magnet, Minus, MousePointer2, MoveUpRight, Slash, Square, Trash2, Type, X } from "lucide-react";

const I = 16;
// 피보나치·XABCD·BOS는 맞는 아이콘이 없어 글자로 둡니다(차트 도구에서 흔히 쓰는 표기).
const ICON: Record<Tool, React.ReactNode> = {
  select: <MousePointer2 size={I} />, trend: <Slash size={I} />, hline: <Minus size={I} />, fib: "F", xabcd: "XA", bos: "BOS",
  brush: <Brush size={I} />, text: <Type size={I} />, rect: <Square size={I} />, position: <ChevronsUpDown size={I} />, arrow: <MoveUpRight size={I} />,
};

export function DrawingToolbar(props: {
  tool: Tool;
  setTool: (t: Tool) => void;
  magnet: boolean;
  setMagnet: (v: boolean) => void;
  continuous: boolean;
  setContinuous: (v: boolean) => void;
  hidden: boolean;
  setHidden: (v: boolean) => void;
  count: number;
  onClear: () => void;
}) {
  const { setTool, setMagnet, magnet } = props;
  // 단축키: V L H F X B T R P A, M = 자석
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest("input, textarea, select")) return;
      const k = e.key.toLowerCase();
      if (k === "m") return setMagnet(!magnet);
      const t = TOOLS.find((x) => x.key === k);
      if (t) setTool(t.tool);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setTool, setMagnet, magnet]);

  return (
    <div className="draw-bar">
      {TOOLS.map((t) => (
        <button
          key={t.tool}
          className={props.tool === t.tool ? "on" : ""}
          title={`${t.label}${t.key ? ` · ${t.key.toUpperCase()}` : ""}`}
          onClick={() => setTool(t.tool)}
        >
          {ICON[t.tool]}
        </button>
      ))}
      <hr />
      <button className={props.magnet ? "on" : ""} title={`자석: ${props.magnet ? "켜짐" : "꺼짐"} — 점이 캔들 시가·고가·저가·종가에 붙습니다 · M`} onClick={() => setMagnet(!magnet)}><Magnet size={I} /></button>
      <button className={props.continuous ? "on" : ""} title={`연속 그리기: ${props.continuous ? "켜짐" : "꺼짐"}`} onClick={() => props.setContinuous(!props.continuous)}><InfinityIcon size={I} /></button>
      <button className={props.hidden ? "on" : ""} title="드로잉 모두 숨기기" onClick={() => props.setHidden(!props.hidden)}>{props.hidden ? <EyeOff size={I} /> : <Eye size={I} />}</button>
      <button title={`드로잉 전체 삭제 (${props.count}개)`} onClick={props.onClear} disabled={!props.count}><Trash2 size={I} /></button>
    </div>
  );
}

export function IndicatorMenu(props: {
  active: ActiveIndicator[];
  setActive: (fn: (a: ActiveIndicator[]) => ActiveIndicator[]) => void;
  showLiq: boolean;
  setShowLiq: (v: boolean) => void;
  showCal: boolean;
  setShowCal: (v: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const toggle = (id: string) =>
    props.setActive((a) => {
      if (a.some((x) => x.id === id)) return a.filter((x) => x.id !== id);
      const def = INDICATORS.find((d) => d.id === id)!;
      return [...a, { id, params: defaultParams(def) }];
    });
  const setParam = (id: string, key: string, value: number) =>
    props.setActive((a) => a.map((x) => (x.id === id ? { ...x, params: { ...x.params, [key]: value } } : x)));

  return (
    <div className="pop-wrap">
      <button className={`ind-btn ${open ? "on" : ""}`} onClick={() => setOpen((v) => !v)}><Activity size={13} /> 보조지표 {props.active.length ? `(${props.active.length})` : ""}</button>
      {open && (
        <>
          <div className="pop-back" onClick={() => setOpen(false)} />
          <div className="popover ind-menu">
            {/* 모바일에선 화면 아래에서 올라오는 시트로 보여서 제목·닫기 버튼을 둡니다 */}
            <div className="ind-head m-only">
              <b>보조지표</b>
              <button className="ghost" onClick={() => setOpen(false)}><X size={18} /></button>
            </div>
            {INDICATORS.map((def) => {
              const on = props.active.find((x) => x.id === def.id);
              return (
                <div key={def.id} className="ind-row">
                  <label className="check">
                    <input type="checkbox" checked={!!on} onChange={() => toggle(def.id)} />
                    {def.name}
                    <span className="muted small">{def.pane === "sub" ? "하단" : ""}</span>
                  </label>
                  {on && def.params.length > 0 && (
                    <div className="row params">
                      {def.params.map((p) => (
                        <label key={p.key} className="muted small">
                          {p.label}
                          <input
                            className="mini"
                            defaultValue={on.params[p.key]}
                            onBlur={(e) => {
                              const v = Number(e.target.value);
                              if (v > 0) setParam(def.id, p.key, v);
                            }}
                          />
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            <hr />
            <label className="check">
              <input type="checkbox" checked={props.showLiq} onChange={(e) => props.setShowLiq(e.target.checked)} />
              청산 막대 <span className="muted small">거래량 자리에 위=숏 청산, 아래=롱 청산 (앱을 켠 뒤부터 수집)</span>
            </label>
            <label className="check">
              <input type="checkbox" checked={props.showCal} onChange={(e) => props.setShowCal(e.target.checked)} />
              경제 일정 <span className="muted small">헤더 경제 일정 필터에 맞는 일정을 세로선으로 표시</span>
            </label>
          </div>
        </>
      )}
    </div>
  );
}

/** BTC AI 작도 선 터치 알림 설정(종 버튼) */
export function AlertMenu({ cfg, setCfg }: { cfg: LineAlertConfig; setCfg: (fn: (c: LineAlertConfig) => LineAlertConfig) => void }) {
  const [open, setOpen] = useState(false);
  const toggle = () => {
    if (!cfg.on) requestNotifyPermission(); // 버튼을 누른 순간에만 권한을 물을 수 있음
    setCfg((c) => ({ ...c, on: !c.on }));
  };
  // 분봉은 여러 개 고를 수 있고, 최소 하나는 남김
  const toggleFrame = (f: AlertFrame) =>
    setCfg((c) => {
      const has = c.frames.includes(f);
      if (has && c.frames.length === 1) return c;
      return { ...c, frames: has ? c.frames.filter((x) => x !== f) : ALERT_FRAMES.filter((x) => x === f || c.frames.includes(x)) };
    });
  return (
    <div className="pop-wrap">
      <button className={cfg.on ? "on" : ""} title="BTC AI 작도 선 터치 알림" onClick={() => setOpen((v) => !v)}>
        {cfg.on ? <BellRing size={14} /> : <Bell size={14} />}
      </button>
      {open && (
        <>
          <div className="pop-back" onClick={() => setOpen(false)} />
          <div className="popover right alert-menu">
            <b>선 터치 알림</b>
            <div className="muted small">BTC 차트에 AI 작도가 그리는 추세선·채널·지지·저항선에 가격이 닿으면 알립니다. 고른 분봉의 선을 모두 감시하고, 같은 선은 30분에 한 번.</div>
            <label className="check">
              <input type="checkbox" checked={cfg.on} onChange={toggle} /> 알림 켜기
            </label>
            <div className="row">
              <span className="muted small">감시 분봉</span>
              <div className="seg small-seg">
                {ALERT_FRAMES.map((f) => (
                  <button key={f} className={cfg.frames.includes(f) ? "on" : ""} onClick={() => toggleFrame(f)}>{f}</button>
                ))}
              </div>
            </div>
            <div className="muted tiny">앱(또는 이 페이지)이 켜져 있는 동안만 동작합니다.{!notifySupported() && " 이 브라우저는 알림을 지원하지 않아 화면 안내로만 표시합니다."}</div>
          </div>
        </>
      )}
    </div>
  );
}
