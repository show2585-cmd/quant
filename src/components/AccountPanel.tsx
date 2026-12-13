"use client";
import { useEffect, useState } from "react";
import { okx } from "@/lib/api";
import { sideOf, type Balance, type Order, type Position } from "@/lib/useAccount";
import { useConfirm } from "@/components/Confirm";

type Props = {
  positions: Position[];
  orders: Order[];
  balance: Balance | null;
  error: string | null;
  onRefresh: () => void;
  onSelect: (instId: string) => void;
};

const time = (ms: string) => new Date(+ms).toLocaleString("ko-KR", { hour12: false, month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });

export default function AccountPanel({ positions, orders, balance, error, onRefresh, onSelect }: Props) {
  const confirm = useConfirm();
  const [tab, setTab] = useState<"pos" | "ord" | "hist" | "bal">("pos");
  const [filter, setFilter] = useState<"all" | "long" | "short">("all");
  const [history, setHistory] = useState<Order[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (tab !== "hist") return;
    const load = () => okx<Order>("GET", "/api/v5/trade/orders-history?instType=SWAP&limit=100").then(setHistory).catch((e) => setMsg(e.message));
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [tab]);

  const act = async (title: string, rows: string[], fn: () => Promise<unknown>) => {
    setMsg(null);
    if (!(await confirm(title, rows))) return;
    try {
      await fn();
      onRefresh();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  const closePos = (p: Position) =>
    act(`${p.instId} 시장가 청산`, [`${sideOf(p) === "long" ? "롱" : "숏"} ${Math.abs(+p.pos)}계약 전부`], () =>
      okx("POST", "/api/v5/trade/close-position", { instId: p.instId, mgnMode: p.mgnMode, ...(p.posSide !== "net" && { posSide: p.posSide }) }),
    );
  const cancel = (o: Order) =>
    act(`${o.instId} 주문 취소`, [`${o.side === "buy" ? "매수" : "매도"} ${o.px || "시장가"} × ${o.sz}`], () =>
      okx("POST", "/api/v5/trade/cancel-order", { instId: o.instId, ordId: o.ordId }),
    );

  const shown = positions.filter((p) => filter === "all" || sideOf(p) === filter);
  const totalPnl = shown.reduce((a, p) => a + Number(p.upl), 0);

  return (
    <div className="panel account">
      <div className="tabs">
        <button className={tab === "pos" ? "on" : ""} onClick={() => setTab("pos")}>포지션 ({positions.length})</button>
        <button className={tab === "ord" ? "on" : ""} onClick={() => setTab("ord")}>주문 ({orders.length})</button>
        <button className={tab === "hist" ? "on" : ""} onClick={() => setTab("hist")}>내역</button>
        <button className={tab === "bal" ? "on" : ""} onClick={() => setTab("bal")}>잔고</button>
        {tab === "pos" && (
          <select className="mini-select" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
            <option value="all">ALL</option>
            <option value="long">LONG</option>
            <option value="short">SHORT</option>
          </select>
        )}
        <span className="spacer" />
        {tab === "pos" && <span className={totalPnl >= 0 ? "up" : "down"}>PnL: {totalPnl.toFixed(2)}</span>}
        {balance && <span className="muted">총자산 {Number(balance.totalEq).toFixed(2)} USD</span>}
      </div>
      {error && <div className="status down">{error}</div>}
      {msg && <div className="status down">{msg}</div>}

      <div className="scroll">
        {tab === "pos" && (
          <table>
            <thead>
              <tr><th>종목</th><th>방향</th><th>수량</th><th>진입가</th><th>마크가</th><th>청산가</th><th>레버리지</th><th>미실현손익</th><th>증거금</th><th /></tr>
            </thead>
            <tbody>
              {shown.map((p) => {
                const s = sideOf(p);
                return (
                  <tr key={p.instId + p.posSide}>
                    <td className="link" onClick={() => onSelect(p.instId)}>{p.instId}</td>
                    <td className={s === "long" ? "up" : "down"}>{s === "long" ? "롱" : "숏"} · {p.mgnMode === "cross" ? "교차" : "격리"}</td>
                    <td>{Math.abs(Number(p.pos))}</td>
                    <td>{p.avgPx}</td>
                    <td>{p.markPx}</td>
                    <td>{p.liqPx || "-"}</td>
                    <td>{p.lever}x</td>
                    <td className={Number(p.upl) >= 0 ? "up" : "down"}>{Number(p.upl).toFixed(2)} ({(Number(p.uplRatio) * 100).toFixed(2)}%)</td>
                    <td>{Number(p.imr || p.margin).toFixed(2)}</td>
                    <td><button onClick={() => closePos(p)}>시장가 청산</button></td>
                  </tr>
                );
              })}
              {!shown.length && <tr><td colSpan={10} className="muted center">오픈 포지션 없음</td></tr>}
            </tbody>
          </table>
        )}

        {tab === "ord" && (
          <table>
            <thead>
              <tr><th>시간</th><th>종목</th><th>방향</th><th>유형</th><th>가격</th><th>수량</th><th>체결</th><th /></tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.ordId}>
                  <td>{time(o.cTime)}</td>
                  <td className="link" onClick={() => onSelect(o.instId)}>{o.instId}</td>
                  <td className={o.side === "buy" ? "up" : "down"}>{o.side === "buy" ? "매수" : "매도"}{o.posSide !== "net" ? ` (${o.posSide})` : ""}</td>
                  <td>{o.ordType}</td>
                  <td>{o.px || "시장가"}</td>
                  <td>{o.sz}</td>
                  <td>{o.accFillSz}</td>
                  <td><button onClick={() => cancel(o)}>취소</button></td>
                </tr>
              ))}
              {!orders.length && <tr><td colSpan={8} className="muted center">미체결 주문 없음</td></tr>}
            </tbody>
          </table>
        )}

        {tab === "hist" && (
          <table>
            <thead>
              <tr><th>시간</th><th>종목</th><th>방향</th><th>유형</th><th>상태</th><th>체결가</th><th>체결 수량</th><th>실현손익</th><th>수수료</th></tr>
            </thead>
            <tbody>
              {history.map((o) => (
                <tr key={o.ordId}>
                  <td>{time(o.cTime)}</td>
                  <td className="link" onClick={() => onSelect(o.instId)}>{o.instId}</td>
                  <td className={o.side === "buy" ? "up" : "down"}>{o.side === "buy" ? "매수" : "매도"}{o.posSide !== "net" ? ` (${o.posSide})` : ""}</td>
                  <td>{o.ordType}</td>
                  <td>{o.state === "filled" ? "체결" : o.state === "canceled" ? "취소" : o.state}</td>
                  <td>{o.avgPx || "-"}</td>
                  <td>{o.accFillSz}</td>
                  <td className={Number(o.pnl) >= 0 ? "up" : "down"}>{Number(o.pnl || 0).toFixed(2)}</td>
                  <td className="muted">{Number(o.fee || 0).toFixed(4)}</td>
                </tr>
              ))}
              {!history.length && <tr><td colSpan={9} className="muted center">최근 7일 내역 없음</td></tr>}
            </tbody>
          </table>
        )}

        {tab === "bal" && (
          <table>
            <thead>
              <tr><th>코인</th><th>자산</th><th>사용 가능</th><th>미실현손익</th></tr>
            </thead>
            <tbody>
              {(balance?.details ?? []).map((d) => (
                <tr key={d.ccy}><td>{d.ccy}</td><td>{d.eq}</td><td>{d.availBal}</td><td>{d.upl}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
