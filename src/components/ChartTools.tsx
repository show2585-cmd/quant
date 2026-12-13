"use client";
import { useEffect, useState } from "react";
import { TOOLS, type Tool } from "@/lib/drawings";
import { INDICATORS, defaultParams, type ActiveIndicator } from "@/lib/indicators";

const ICON: Record<Tool, string> = {
  select: "↖", trend: "╱", hline: "―", fib: "F", xabcd: "XA", bos: "BOS", brush: "✎", text: "T", rect: "▭", position: "⇅", arrow: "➚",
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
      <button className={props.magnet ? "on" : ""} title={`자석: ${props.magnet ? "켜짐" : "꺼짐"} — 점이 캔들 시가·고가·저가·종가에 붙습니다 · M`} onClick={() => setMagnet(!magnet)}>⊙</button>
      <button className={props.continuous ? "on" : ""} title={`연속 그리기: ${props.continuous ? "켜짐" : "꺼짐"}`} onClick={() => props.setContinuous(!props.continuous)}>∞</button>
      <button className={props.hidden ? "on" : ""} title="드로잉 모두 숨기기" onClick={() => props.setHidden(!props.hidden)}>◌</button>
      <button title={`드로잉 전체 삭제 (${props.count}개)`} onClick={props.onClear} disabled={!props.count}>🗑</button>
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
      <button className={open ? "on" : ""} onClick={() => setOpen((v) => !v)}>보조지표 {props.active.length ? `(${props.active.length})` : ""}</button>
      {open && (
        <>
          <div className="pop-back" onClick={() => setOpen(false)} />
          <div className="popover ind-menu">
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
