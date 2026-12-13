"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { okx } from "@/lib/api";
import { Loading } from "@/components/Loading";

type Tick = { last: number; change: number; turnover: number };
const base = (id: string) => id.split("-")[0];

// 한국어 이름으로도 찾을 수 있게: 한글 이름 → 기초자산 코드
const KO_NAMES: Record<string, string[]> = {
  "SK하이닉스": ["SKHYNIX", "SKHY", "CSOPSKHYNIX2L"],
  "삼성전자": ["SAMSUNG", "CSOPSAMSUNG2L"],
  "현대차": ["HYUNDAI"],
  "네이버": ["NAVER"],
  "한미반도체": ["HANMI"],
  "키옥시아": ["KIOXIA"],
  "엔비디아": ["NVDA"],
  "애플": ["AAPL"],
  "테슬라": ["TSLA"],
  "마이크론": ["MU"],
  "구글": ["GOOGL"],
  "마이크로소프트": ["MSFT"],
  "아마존": ["AMZN"],
  "팔란티어": ["PLTR"],
  "오라클": ["ORCL"],
  "브로드컴": ["AVGO"],
  "코인베이스": ["COIN"],
  "로빈후드": ["HOOD"],
  "서클": ["CRCL"],
  "TSMC": ["TSM"],
  "나스닥": ["QQQ", "US100", "XQQQ"],
  "S&P500": ["SPY"],
  "오픈AI": ["OPENAI"],
  "비트코인": ["BTC"],
  "이더리움": ["ETH"],
  "솔라나": ["SOL"],
  "리플": ["XRP"],
  "도지코인": ["DOGE"],
  "에이다": ["ADA"],
  "체인링크": ["LINK"],
};
const koOf = (b: string) => Object.keys(KO_NAMES).find((k) => KO_NAMES[k].includes(b));

/** `/` 또는 Ctrl/⌘+K로 여는 종목 검색 팝업 */
export function SymbolSearch(props: { ids: string[]; current: string; recent: string[]; onSelect: (id: string) => void; onClose: () => void }) {
  const { ids, current, recent, onSelect, onClose } = props;
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [ticks, setTicks] = useState<Record<string, Tick>>({});
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    okx<{ instId: string; last: string; open24h: string; volCcy24h: string }>("GET", "/api/v5/market/tickers?instType=SWAP")
      .then((rows) =>
        setTicks(
          Object.fromEntries(
            rows.map((r) => [r.instId, { last: +r.last, change: +r.open24h ? (+r.last / +r.open24h - 1) * 100 : 0, turnover: +r.volCcy24h * +r.last }]),
          ),
        ),
      )
      .catch(() => {});
  }, []);

  const results = useMemo(() => {
    const s = q.trim().toUpperCase().replace(/[\s/]/g, "");
    if (!s) {
      const rec = recent.filter((id) => ids.includes(id));
      const byVol = [...ids].sort((a, b) => (ticks[b]?.turnover ?? 0) - (ticks[a]?.turnover ?? 0));
      return [...rec, ...byVol.filter((id) => !rec.includes(id))].slice(0, 60);
    }
    // 기초자산 일치 > 앞부분 일치 > 포함 순, 같은 순위는 거래대금 순
    const koHits = new Set(
      Object.entries(KO_NAMES)
        .filter(([k]) => k.toUpperCase().replace(/\s/g, "").includes(s))
        .flatMap(([, v]) => v),
    );
    const rank = (id: string) => {
      const b = base(id);
      if (koHits.has(b)) return 0;
      const flat = id.replace(/-/g, "");
      if (b === s) return 0;
      if (b.startsWith(s)) return 1;
      if (flat.includes(s)) return 2;
      return 9;
    };
    return ids
      .map((id) => ({ id, r: rank(id) }))
      .filter((x) => x.r < 9)
      .sort((a, b) => a.r - b.r || (ticks[b.id]?.turnover ?? 0) - (ticks[a.id]?.turnover ?? 0))
      .slice(0, 60)
      .map((x) => x.id);
  }, [q, ids, recent, ticks]);

  useEffect(() => {
    listRef.current?.querySelector(".ss-row.sel")?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  const pick = (id?: string) => {
    if (!id) return;
    onSelect(id);
    onClose();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") onClose();
    else if (e.key === "ArrowDown") { e.preventDefault(); setSel((i) => Math.min(i + 1, results.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSel((i) => Math.max(i - 1, 0)); }
    else if (e.key === "Enter") pick(results[sel]);
  };

  const usd = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(0)}K` : n.toFixed(0));

  return (
    <div className="modal-back ss-back" onMouseDown={onClose}>
      <div className="ss" onMouseDown={(e) => e.stopPropagation()}>
        <input
          autoFocus
          className="ss-input"
          placeholder="종목 검색 (예: btc, 솔라나, 하이닉스, nvda)"
          value={q}
          onChange={(e) => { setQ(e.target.value.replace(/^\//, "")); setSel(0); }}
          onKeyDown={onKey}
        />
        <div className="ss-head"><span>종목</span><span>가격</span><span>24h</span><span>거래대금</span></div>
        <div className="ss-list" ref={listRef}>
          {!q.trim() && recent.length > 0 && <div className="ss-group muted tiny">최근 · 거래대금 순</div>}
          {results.map((id, i) => {
            const t = ticks[id];
            return (
              <div
                key={id}
                className={`ss-row ${i === sel ? "sel" : ""} ${id === current ? "cur" : ""}`}
                onMouseEnter={() => setSel(i)}
                onClick={() => pick(id)}
              >
                <span><b>{base(id)}</b>{koOf(base(id)) && <span className="ss-ko">{koOf(base(id))}</span>}<span className="muted">/{id.split("-")[1]} 무기한</span>{recent.includes(id) && !q.trim() && <span className="ss-recent">최근</span>}</span>
                <span className="mono">{t ? t.last : "-"}</span>
                {/* 데모 환경의 비정상 시가(±1000% 초과)는 표시하지 않음 */}
                <span className={`mono ${t && t.change >= 0 ? "up" : "down"}`}>{t && Math.abs(t.change) <= 1000 ? `${t.change >= 0 ? "+" : ""}${t.change.toFixed(2)}%` : "-"}</span>
                <span className="mono muted">{t ? usd(t.turnover) : "-"}</span>
              </div>
            );
          })}
          {!ids.length ? <Loading text="종목 목록 불러오는 중" className="center" /> : results.length === 0 && <div className="muted center pad">“{q}” 종목이 없습니다</div>}
        </div>
        <div className="ss-foot muted tiny">↑↓ 이동 · Enter 선택 · Esc 닫기 · 어디서나 <kbd>/</kbd> 또는 <kbd>⌘K</kbd></div>
      </div>
    </div>
  );
}
