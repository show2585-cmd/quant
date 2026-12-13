"use client";
import { useState } from "react";
import { X } from "lucide-react";

/** Shift+클릭 빠른 주문 창 */
export function QuickOrder(props: {
  price: string;
  last: number;
  x: number;
  y: number;
  coin: string;
  qty: string;
  tpslNote: string;
  onSubmit: (side: "long" | "short", qty: string) => void;
  onClose: () => void;
}) {
  const [qty, setQty] = useState(props.qty);
  const diff = props.last ? (Number(props.price) / props.last - 1) * 100 : 0;
  return (
    <div className="quick" data-ui style={{ left: Math.max(4, props.x - 110), top: props.y + 10 }}>
      <div className="row between">
        <b>빠른 주문</b>
        <button onClick={props.onClose}><X size={14} /></button>
      </div>
      <div className="row between small">
        <span className="muted">가격</span>
        <span>{props.price} <span className={diff >= 0 ? "up" : "down"}>({diff >= 0 ? "+" : ""}{diff.toFixed(2)}%)</span></span>
      </div>
      <label>수량 ({props.coin})</label>
      <input autoFocus value={qty} onChange={(e) => setQty(e.target.value)} placeholder="0" />
      {props.tpslNote && <div className="muted small">{props.tpslNote}</div>}
      <div className="row buttons">
        <button className="buy" onClick={() => props.onSubmit("long", qty)}>롱 지정가</button>
        <button className="sell" onClick={() => props.onSubmit("short", qty)}>숏 지정가</button>
      </div>
      <div className="muted small">현재가보다 불리한 가격의 지정가는 즉시 체결됩니다.</div>
    </div>
  );
}
