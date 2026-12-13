"use client";
import { useEffect, useRef } from "react";
import { okx } from "@/lib/api";
import { publicSocket } from "@/lib/okx-ws";
import { analyze, type AutoLine } from "@/lib/autodraw";
import { checkLines } from "@/lib/line-alert";
import type { Bar } from "@/lib/indicators";

export const ALERT_INST = "BTC-USDT-SWAP";
export const ALERT_FRAMES = ["1H", "4H", "1D"] as const;
export type AlertFrame = (typeof ALERT_FRAMES)[number];
/** frames = 동시에 감시할 분봉(각 분봉에서 AI 작도가 그리는 선을 모두 봄) */
export type LineAlertConfig = { on: boolean; frames: AlertFrame[] };
export const DEFAULT_LINE_ALERT: LineAlertConfig = { on: false, frames: [...ALERT_FRAMES] };

/** 안드로이드 앱(웹뷰)이 넣어 주는 알림 함수. 브라우저에선 없음 */
type AndroidBridge = { notify(title: string, body: string): void; requestPermission(): void; canNotify(): boolean };
const android = () => (window as unknown as { QuantAndroid?: AndroidBridge }).QuantAndroid;

/** 알림 권한 요청(켜는 버튼을 누를 때). 앱이면 안드로이드 권한 창, 브라우저면 웹 알림 권한 */
export function requestNotifyPermission() {
  const a = android();
  if (a) return a.requestPermission();
  if ("Notification" in window && Notification.permission === "default") void Notification.requestPermission();
}

export function notifySupported() {
  return !!android() || "Notification" in window;
}

function notify(title: string, body: string) {
  const a = android();
  if (a) return a.notify(title, body);
  if ("Notification" in window && Notification.permission === "granted") new Notification(title, { body });
}

/**
 * BTC 차트에서 AI 작도가 그리는 선(추세선·채널·지지·저항)에 가격이 닿으면 알립니다.
 * 고른 분봉(1H·4H·1D)마다 선을 따로 계산해 함께 감시합니다.
 * 페이지(앱)가 켜져 있는 동안만 동작합니다. 선은 1분마다 최근 300봉으로 다시 계산합니다.
 */
export function useLineAlerts(cfg: LineAlertConfig, onAlert: (text: string) => void) {
  const lines = useRef(new Map<AlertFrame, AutoLine[]>());
  const last = useRef(new Map<AlertFrame, Map<string, number>>()); // 분봉별 선 키 → 마지막 알림 시각
  const onAlertRef = useRef(onAlert);
  useEffect(() => {
    onAlertRef.current = onAlert;
  });

  const framesKey = cfg.frames.join(",");
  useEffect(() => {
    const frames = framesKey ? (framesKey.split(",") as AlertFrame[]) : [];
    if (!cfg.on || !frames.length) return;
    let alive = true;
    let prev: number | null = null;
    lines.current = new Map();

    const loadFrame = (frame: AlertFrame) =>
      okx<string[]>("GET", `/api/v5/market/candles?instId=${ALERT_INST}&bar=${frame}&limit=300`)
        .then((rows) => {
          const bars: Bar[] = rows
            .map((k) => ({ time: Number(k[0]) / 1000, open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5] }))
            .reverse();
          if (alive) lines.current.set(frame, analyze(bars));
        })
        .catch((e) => console.warn("line-alert", frame, e));
    const load = () => frames.forEach((f) => void loadFrame(f));
    load();
    const timer = setInterval(load, 60_000);

    const unsub = publicSocket().subscribe({ channel: "tickers", instId: ALERT_INST }, (m) => {
      const cur = Number(m.data[0]?.last);
      if (!(cur > 0)) return;
      for (const [frame, ls] of lines.current) {
        if (!last.current.has(frame)) last.current.set(frame, new Map());
        for (const { line, value } of checkLines(ls, prev, cur, Date.now(), last.current.get(frame)!)) {
          const title = `BTC ${frame} ${line.label.replace(/ \d+회$/, "")} 터치`;
          const body = `현재가 ${cur.toLocaleString()} · 선 ${value.toLocaleString(undefined, { maximumFractionDigits: 1 })}`;
          notify(title, body);
          onAlertRef.current(`${title} · ${body}`);
        }
      }
      prev = cur;
    });

    return () => {
      alive = false;
      clearInterval(timer);
      unsub();
    };
  }, [cfg.on, framesKey]);
}
