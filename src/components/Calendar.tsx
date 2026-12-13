"use client";
import type { EconEvent } from "@/lib/useMarket";
import { COUNTRY_KO, tipKo, titleKo } from "@/lib/econ-ko";
import { Loading } from "@/components/Loading";

export type CalFilter = { impacts: EconEvent["impact"][]; currency: string };
export const DEFAULT_CAL_FILTER: CalFilter = { impacts: ["High"], currency: "USD" };
export const filterEvents = (events: EconEvent[], f: CalFilter) =>
  events.filter((e) => f.impacts.includes(e.impact) && (f.currency === "ALL" || e.country === f.currency));

const IMPACT_KO: Record<EconEvent["impact"], string> = { High: "높음", Medium: "중간", Low: "낮음", Holiday: "휴일" };
const CURRENCIES = ["USD", "EUR", "JPY", "GBP", "CNY", "ALL"];
const flag = (c: string) => COUNTRY_KO[c]?.flag ?? c;
const soon = (ms: number) => (ms < 10 * 60000 ? "곧 발표" : `${timeLeft(ms)} 후`);

export const timeLeft = (ms: number) => {
  const m = Math.max(0, Math.floor(ms / 60000));
  return m < 60 ? `${m}분` : m < 1440 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : `${Math.floor(m / 1440)}일 ${Math.floor((m % 1440) / 60)}시간`;
};
const day = (ts: number) => new Date(ts).toLocaleDateString("ko-KR", { month: "long", day: "numeric", weekday: "short" });
const hm = (ts: number) => new Date(ts).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });

/** 헤더용: 다음 일정까지 남은 시간. 누르면 일정 패널을 엽니다. */
export function NextEventChip({ events, loading, filter, now, onOpen }: { events: EconEvent[]; loading: boolean; filter: CalFilter; now: number; onOpen: () => void }) {
  const next = filterEvents(events, filter).find((e) => e.ts > now);
  return (
    <button className="h-stat h-btn" onClick={onOpen} title="경제 일정 열기">
      <span className="h-label">다음 경제 일정</span>
      <span className="h-value">
        {next ? (
          <>
            <span className={`dot ${next.impact}`} /> {flag(next.country)} {titleKo(next.title)} <span className="accent">· {soon(next.ts - now)}</span>
          </>
        ) : (
          <span className="muted">{loading ? "불러오는 중…" : "이번 주 남은 일정 없음"}</span>
        )}
      </span>
    </button>
  );
}

export function CalendarPanel(props: { events: EconEvent[]; loading: boolean; error: string | null; filter: CalFilter; setFilter: (fn: (f: CalFilter) => CalFilter) => void; now: number }) {
  const { filter, now } = props;
  const list = filterEvents(props.events, filter);
  const next = list.find((e) => e.ts > now);
  const toggleImpact = (i: EconEvent["impact"]) =>
    props.setFilter((f) => ({ ...f, impacts: f.impacts.includes(i) ? f.impacts.filter((x) => x !== i) : [...f.impacts, i] }));

  if (props.loading) return <div className="side-body"><Loading text="경제 일정 불러오는 중" /></div>;

  return (
    <div className="side-body">
      {next ? (
        <div className="card next-card">
          <div className="muted small">다음 일정 · {day(next.ts)} {hm(next.ts)}</div>
          <div className="next-title" title={next.title}><span className={`dot ${next.impact}`} /> {flag(next.country)} {titleKo(next.title)}</div>
          {tipKo(next.title, next.country) && <div className="cal-tip">{tipKo(next.title, next.country)}</div>}
          <div className="row between">
            <span className="accent big-num">{soon(next.ts - now)}</span>
            <span className="muted small">{next.forecast && `예상 ${next.forecast}`}{next.previous && ` · 이전 ${next.previous}`}</span>
          </div>
        </div>
      ) : (
        <div className="card muted small">{props.error ? props.error : "이번 주 남은 일정이 없습니다. 다음 주 일정은 주말에 피드가 바뀐 뒤 나타납니다."}</div>
      )}

      <div className="filters">
        {(["High", "Medium", "Low"] as const).map((i) => (
          <button key={i} className={`chip-btn ${filter.impacts.includes(i) ? "on" : ""}`} onClick={() => toggleImpact(i)}>
            <span className={`dot ${i}`} /> {IMPACT_KO[i]}
          </button>
        ))}
        <select className="mini-select" value={filter.currency} onChange={(e) => props.setFilter((f) => ({ ...f, currency: e.target.value }))}>
          {CURRENCIES.map((c) => <option key={c} value={c}>{c === "ALL" ? "전체 국가" : `${flag(c)} ${COUNTRY_KO[c]?.name ?? c}`}</option>)}
        </select>
      </div>

      <div className="scroll cal-list">
        {list.map((e, k) => {
          const d = day(e.ts);
          const head = k === 0 || day(list[k - 1].ts) !== d;
          return (
            <div key={k}>
              {head && <div className="cal-day">{d}</div>}
              <div className={`cal-row ${e.ts < now ? "past" : ""} ${e === next ? "next" : ""}`}>
                <span className="mono">{hm(e.ts)}</span>
                <span className={`dot ${e.impact}`} />
                <div className="cal-main">
                  <div className="cal-title" title={e.title}>{flag(e.country)} {titleKo(e.title)}</div>
                  {e.impact === "High" && tipKo(e.title, e.country) && e.ts >= now && <div className="cal-tip">{tipKo(e.title, e.country)}</div>}
                  {(e.forecast || e.previous) && (
                    <div className="muted small mono">{e.forecast && `예상 ${e.forecast}`}{e.forecast && e.previous && " · "}{e.previous && `이전 ${e.previous}`}</div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
        {!list.length && <div className="muted small pad">조건에 맞는 일정이 없습니다</div>}
      </div>
      <div className="muted tiny">출처 ForexFactory(이번 주) · 한국 시간 기준 · 이름에 마우스를 올리면 영문 원문</div>
    </div>
  );
}
