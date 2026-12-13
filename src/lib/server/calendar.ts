// 서버 전용: ForexFactory 이번 주 경제 일정(비공식 공개 피드).
// 자주 부르면 429로 막히므로: 30분 캐시, 실패 후 5분간 재시도 안 함, 디스크에 저장해 재시작해도 유지.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const FEED = "https://nfs.faireconomy.media/ff_calendar_thisweek.json";
const FILE = path.join(process.cwd(), ".cache", "calendar.json");
const FRESH = 30 * 60_000;
const BACKOFF = 5 * 60_000;

export type RawEvent = { title: string; country: string; date: string; impact: string; forecast: string; previous: string };

let cache: { at: number; events: RawEvent[] } | null = null;
let failedAt = 0;

async function loadDisk() {
  if (cache) return;
  try {
    cache = JSON.parse(await readFile(FILE, "utf8"));
  } catch {
    // 저장본 없음
  }
}

/** 일정 목록. 피드가 막혀도 저장본이 있으면 그걸 돌려주고, 아무것도 없으면 throw */
export async function getCalendar(): Promise<RawEvent[]> {
  await loadDisk();
  if (cache && Date.now() - cache.at < FRESH) return cache.events;
  if (Date.now() - failedAt < BACKOFF) {
    if (cache) return cache.events;
    throw new Error("일정 피드가 잠시 막혔습니다. 5분 뒤 다시 시도합니다");
  }
  try {
    const res = await fetch(FEED, { cache: "no-store" });
    if (!res.ok) throw new Error(`일정 피드 응답 ${res.status}`);
    cache = { at: Date.now(), events: await res.json() };
    // Vercel처럼 디스크가 읽기 전용이면 저장은 건너뛰고 메모리 캐시만 씁니다.
    await mkdir(path.dirname(FILE), { recursive: true })
      .then(() => writeFile(FILE, JSON.stringify(cache)))
      .catch(() => {});
    return cache.events;
  } catch (e) {
    failedAt = Date.now();
    if (cache) return cache.events;
    throw new Error(`${(e as Error).message} — 5분 뒤 다시 시도합니다`);
  }
}
