"use client";
import { useEffect, useState } from "react";
import { useFunding, type EconEvent } from "@/lib/useMarket";
import { NextEventChip, type CalFilter } from "@/components/Calendar";
import { Loading } from "@/components/Loading";

type Ticker = { last: string; open24h: string; high24h: string; low24h: string; volCcy24h: string };
const pad = (n: number) => String(n).padStart(2, "0");

export default function MarketHeader(props: {
  instId: string;
  ticker: Ticker | null;
  events: EconEvent[];
  calLoading: boolean;
  calFilter: CalFilter;
  onOpenCalendar: () => void;
}) {
  const { instId, ticker } = props;
  const funding = useFunding(instId);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const change = ticker ? (Number(ticker.last) / Number(ticker.open24h) - 1) * 100 : 0;
  const left = funding ? Math.max(0, funding.time - now) / 1000 : 0;
  const countdown = `${pad(Math.floor(left / 3600))}:${pad(Math.floor((left % 3600) / 60))}:${pad(Math.floor(left % 60))}`;
  const stat = (label: string, value: React.ReactNode, cls = "") => (
    <div className="h-stat">
      <span className="h-label">{label}</span>
      <span className={`h-value ${cls}`}>{value}</span>
    </div>
  );

  return (
    <>
      {ticker ? (
        <div className="h-price">
          <span className={`last ${change >= 0 ? "up" : "down"}`}>{Number(ticker.last).toLocaleString(undefined, { maximumFractionDigits: 8 })}</span>
          <span className={`pill ${change >= 0 ? "pill-up" : "pill-down"}`}>{`${change >= 0 ? "+" : ""}${change.toFixed(2)}%`}</span>
        </div>
      ) : (
        <div className="h-price"><Loading text="" /></div>
      )}
      <div className="h-sep h-break" />
      {ticker && (
        <>
          {stat("24h 고가", ticker.high24h)}
          {stat("24h 저가", ticker.low24h)}
          {stat("24h 거래량", Number(ticker.volCcy24h).toLocaleString(undefined, { maximumFractionDigits: 0 }))}
        </>
      )}
      {funding && stat(`펀딩 · ${countdown}`, `${(funding.rate * 100).toFixed(4)}%`, funding.rate >= 0 ? "up" : "down")}
      <div className="h-sep" />
      <NextEventChip events={props.events} loading={props.calLoading} filter={props.calFilter} now={now} onOpen={props.onOpenCalendar} />
    </>
  );
}
