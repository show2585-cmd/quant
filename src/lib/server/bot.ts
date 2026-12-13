// 서버 전용: 자동매매 엔진(4시간봉 추세매매). Next 서버 프로세스 안에서 5초마다 돌고, 상태는 .cache/bot.json에 저장합니다.
// 브라우저 탭을 닫아도 서버(npm run dev/start)가 켜져 있으면 계속 동작합니다.
//
// 흐름: 4H 봉 마감 → 신호 판단(실거래 공개 시세) → 시장가 진입 → 거래소 손절 주문
//       → 봉 마감마다 샹들리에 추적 손절을 끌어올림(새 손절을 먼저 걸고 옛 손절 취소) → 손절 체결로 사이클 종료
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { okxRequest } from "@/lib/okx-server";
import { getCalendar } from "@/lib/server/calendar";
import { contractsToCoin, type InstSpec, type PosMode, type Side } from "@/lib/orders";
import { roundTo } from "@/lib/num";
import type { Bar } from "@/lib/indicators";
import {
  DEFAULT_BOT_CONFIG,
  dirOf,
  FRAME,
  FRAME_SEC,
  inBlackout,
  indicators,
  plan,
  signalAt,
  stopPrice,
  trailStop,
  validateConfig,
  type BotConfig,
  type BotState,
  type LogLine,
  type SignalInfo,
} from "@/lib/bot-logic";

const FILE = path.join(process.cwd(), ".cache", "bot.json");

const TICK_MS = 5_000;
const CHECK_MS = 60_000; // 새 4H 봉 마감 확인 주기
const LATE_MS = 15 * 60_000; // 신호 봉 마감 후 이보다 늦으면 진입하지 않음(서버가 꺼져 있었던 경우)
const HISTORY = 1000; // 지표 계산용 4H 봉 수(일봉 EMA50 준비 포함)

const fresh = (): BotState => ({
  enabled: false,
  config: DEFAULT_BOT_CONFIG,
  phase: "off",
  lastBar: 0,
  cycle: null,
  signal: null,
  position: null,
  daily: { day: today(), pnl: 0 },
  stats: { cycles: 0, wins: 0, pnl: 0 },
  log: [],
});

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

/** 저장된 설정에서 지금 쓰는 키만 남깁니다(이전 스케일오더 설정 정리). */
const cleanConfig = (c: Partial<BotConfig> | undefined): BotConfig =>
  Object.fromEntries(Object.keys(DEFAULT_BOT_CONFIG).map((k) => [k, c?.[k as keyof BotConfig] ?? DEFAULT_BOT_CONFIG[k as keyof BotConfig]])) as BotConfig;

type Row = Record<string, string>;
const SIDE_KO: Record<Side, string> = { long: "롱", short: "숏" };
async function call<T = Row>(method: "GET" | "POST", p: string, body?: unknown): Promise<T[]> {
  const r = await okxRequest(method, p, body);
  if (r.code !== "0") {
    const d = Array.isArray(r.data) ? r.data.find((x: Row) => x.sCode && x.sCode !== "0") : null;
    throw new Error(d ? `${d.sCode} ${d.sMsg}` : `${r.code} ${r.msg}`);
  }
  return r.data;
}

const toBar = (k: string[]): Bar => ({ time: Number(k[0]) / 1000, open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5] });
const hhmm = (sec: number) => new Date(sec * 1000).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });

/** 가장 최근에 마감된 4H 봉 시작 시각(초). 실거래 공개 시세 */
async function latestClosed(instId: string) {
  const j = await (await fetch(`https://www.okx.com/api/v5/market/candles?instId=${instId}&bar=${FRAME}&limit=3`, { cache: "no-store" })).json();
  const k = (j.data as string[][] | undefined)?.find((x) => x[8] === "1");
  if (!k) throw new Error("4H 봉 조회 실패");
  return Number(k[0]) / 1000;
}

class Bot {
  s: BotState = fresh();
  private loaded = false;
  private busy = false;
  private lastCheck = 0;
  private lastReason = "";
  private inst: InstSpec | null = null;
  private posMode: PosMode = "long_short_mode";
  private timer: ReturnType<typeof setInterval> | null = null;

  async load() {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const saved = JSON.parse(await readFile(FILE, "utf8")) as BotState;
      // 스케일오더 버전 설정(signal 없음)은 손절 ATR의 의미가 달라서 전략 값은 새 기본값으로
      const old = saved.config && !saved.config.signal;
      this.s = { ...fresh(), ...saved, config: cleanConfig(old ? { ...saved.config, slAtr: undefined, trailAtr: undefined } : saved.config) };
      // 스케일오더 버전에서 저장된 진행 상태는 이어받지 않음
      if (this.s.cycle && !this.s.cycle.entryBar) this.s.cycle = null;
      if (!["off", "waiting", "holding", "paused"].includes(this.s.phase)) this.s.phase = this.s.enabled ? "waiting" : "off";
      if (this.s.signal && !this.s.signal.checks) this.s.signal = null;
    } catch {
      // 처음 실행
    }
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    if (this.s.enabled) this.log("info", "서버 시작: 자동매매 이어서 실행");
  }

  private async save() {
    await mkdir(path.dirname(FILE), { recursive: true });
    await writeFile(FILE, JSON.stringify(this.s, null, 1));
  }

  log(level: LogLine["level"], msg: string) {
    this.s.log = [{ t: Date.now(), level, msg }, ...this.s.log].slice(0, 200);
    void this.save();
  }

  // ── 제어 ─────────────────────────────────────────
  async start(config: BotConfig) {
    const err = validateConfig(config);
    if (err) throw new Error(err);
    if (this.s.enabled) throw new Error("이미 실행 중입니다");
    this.s.config = cleanConfig(config);
    this.inst = null;
    await this.spec();
    // 지금 마감된 봉은 화면 표시만 하고, 다음 봉 마감부터 진입 판단
    const { bars } = await this.load4h();
    this.s.lastBar = bars[bars.length - 1].time;
    this.s.enabled = true;
    this.s.phase = "waiting";
    this.s.cycle = null;
    this.lastCheck = Date.now();
    this.lastReason = "";
    const c = this.s.config;
    this.log(
      "info",
      `자동매매 시작: ${c.instId} · 4H ${c.signal === "breakout" ? "돌파" : "슈퍼트렌드"} · 1회 최대 손실 ${c.riskUsdt} USDT · 다음 판단 ${hhmm(this.s.lastBar + 2 * FRAME_SEC)} (봉 마감)`,
    );
    await this.save();
  }

  async stop() {
    if (!this.s.enabled) return;
    this.s.enabled = false;
    this.s.phase = "off";
    const cy = this.s.cycle;
    this.log(
      "info",
      "자동매매 정지" + (cy?.hadPos ? ` · 보유 포지션과 거래소 손절(${cy.stop})은 그대로 둡니다. 추적 손절은 더 이상 올리지 않습니다` : ""),
    );
    this.s.cycle = null;
    await this.save();
  }

  async setConfig(config: BotConfig) {
    if (this.s.enabled) throw new Error("실행 중에는 설정을 바꿀 수 없습니다. 먼저 정지하세요");
    const err = validateConfig(config);
    if (err) throw new Error(err);
    this.s.config = cleanConfig(config);
    await this.save();
  }

  clearLog() {
    this.s.log = [];
    void this.save();
  }

  // ── OKX 조회 ─────────────────────────────────────
  private async spec() {
    if (this.inst?.instId === this.s.config.instId) return this.inst;
    this.inst = await instSpec(this.s.config.instId);
    const [cfg] = await call("GET", "/api/v5/account/config");
    this.posMode = cfg.posMode as PosMode;
    return this.inst;
  }

  /** side를 주면 그 방향만, 없으면 아무 방향이나(수동 포지션 포함) */
  private async position(side?: Side) {
    const inst = await this.spec();
    const rows = await call("GET", `/api/v5/account/positions?instId=${inst.instId}`);
    const sideOf = (x: Row): Side | null => {
      const n = Number(x.pos);
      if (!n) return null;
      if (x.posSide === "long" || x.posSide === "short") return x.posSide;
      return n > 0 ? "long" : "short";
    };
    const p = rows.find((x) => {
      const sd = sideOf(x);
      return sd && (!side || sd === side);
    });
    if (!p) return null;
    const pos = Math.abs(Number(p.pos));
    return { side: sideOf(p)!, pos, avg: Number(p.avgPx), upl: Number(p.upl), coin: contractsToCoin(pos, inst) };
  }

  private async load4h() {
    const bars = await historyBars(this.s.config.instId, HISTORY);
    if (bars.length < 400) throw new Error(`4H 봉이 부족합니다(${bars.length}개)`);
    const ind = indicators(bars);
    this.s.signal = { ...signalAt(bars, ind, bars.length - 1, this.s.config), at: Date.now() };
    return { bars, ind };
  }

  /** 마지막으로 본 봉 이후 새 4H 봉이 마감됐으면 봉·지표를 돌려줍니다(1분에 한 번 확인). */
  private async newClosedBar() {
    if (Date.now() - this.lastCheck < CHECK_MS) return null;
    this.lastCheck = Date.now();
    if ((await latestClosed(this.s.config.instId)) <= this.s.lastBar) return null;
    const r = await this.load4h();
    this.s.lastBar = r.bars[r.bars.length - 1].time;
    return r;
  }

  private async eventTimes() {
    try {
      const ev = await getCalendar();
      return ev.filter((e) => e.country === "USD" && e.impact === "High").map((e) => Date.parse(e.date));
    } catch {
      return [];
    }
  }

  // ── 매 틱 ────────────────────────────────────────
  async tick() {
    if (this.busy || !this.s.enabled) return;
    this.busy = true;
    try {
      if (this.s.daily.day !== today()) {
        this.s.daily = { day: today(), pnl: 0 };
        if (this.s.phase === "paused") {
          this.s.phase = "waiting";
          this.log("info", "날짜가 바뀌어 일일 손실 정지를 풉니다");
        }
      }
      this.s.position = await this.position(this.s.cycle?.side);
      if (this.s.phase === "holding") await this.manage();
      else if (this.s.phase === "waiting") await this.watch();
      await this.save();
    } catch (e) {
      const msg = (e as Error).message;
      if (msg !== this.lastReason) this.log("error", msg);
      this.lastReason = msg;
    } finally {
      this.busy = false;
    }
  }

  private note(reason: string) {
    if (reason !== this.lastReason) {
      this.lastReason = reason;
      this.log("info", `대기: ${reason}`);
    }
  }

  /** 신호 대기: 새 봉이 마감될 때만 판단 */
  private async watch() {
    const c = this.s.config;
    const nb = await this.newClosedBar();
    if (!nb) return;
    const sig = this.s.signal!;
    if (!sig.ok || !sig.side) return this.note(sig.reason);
    if (Date.now() - (sig.barTime + FRAME_SEC) * 1000 > LATE_MS) return this.note("신호 봉 마감 후 15분이 지나 진입하지 않음");
    if (c.maxDailyLoss > 0 && this.s.daily.pnl <= -c.maxDailyLoss) {
      this.s.phase = "paused";
      return this.log("warn", `오늘 실현 손실 ${this.s.daily.pnl.toFixed(2)} USDT가 한도 ${c.maxDailyLoss}에 도달해 내일까지 정지`);
    }
    if (c.eventBlackout && inBlackout(Date.now(), await this.eventTimes())) return this.note("미국 주요 지표 발표 전후라 진입 보류");
    if (await this.position()) return this.note("이 종목에 이미 포지션이 있어 진입하지 않음(수동 포지션 포함)");
    await this.enter(sig);
  }

  private async enter(sig: SignalInfo) {
    const c = this.s.config;
    const side = sig.side!;
    const inst = await this.spec();
    const lever = await accountLever(c.instId, c.mgnMode);
    const [tk] = await call("GET", `/api/v5/market/ticker?instId=${c.instId}`);
    const p = plan(Number(tk.last), sig.atr, lever, inst, c, side);
    if (!p) return this.note("주문 수량이 최소 단위보다 작습니다(손실 한도·증거금을 늘리세요)");

    const [bal] = await call<{ details: Row[] }>("GET", "/api/v5/account/balance?ccy=USDT");
    const avail = Number(bal?.details?.[0]?.availBal ?? 0);
    if (avail < p.margin) return this.note(`사용 가능 USDT ${avail.toFixed(2)} < 필요 증거금 ${p.margin.toFixed(2)}`);

    const id = Date.now().toString(36);
    await call("POST", "/api/v5/trade/order", {
      instId: c.instId,
      tdMode: c.mgnMode,
      side: side === "long" ? "buy" : "sell",
      ordType: "market",
      sz: p.sz,
      clOrdId: `qb${id}e`,
      ...(this.posMode === "long_short_mode" && { posSide: side }),
    });
    this.s.cycle = {
      id,
      side,
      startedAt: Date.now(),
      entryBar: sig.barTime + FRAME_SEC,
      atr: sig.atr,
      maxLoss: p.maxLoss,
      margin: p.margin,
      hadPos: false,
    };
    this.s.phase = "holding";
    this.lastReason = "";
    this.log(
      "trade",
      `${SIDE_KO[side]} 진입(시장가) ${p.coin} ${inst.instId.split("-")[0]} @ 약 ${tk.last} · 손절 예정 약 ${p.sl} · 최대 손실 ${p.maxLoss.toFixed(2)} USDT · 증거금 ${p.margin.toFixed(2)} USDT`,
    );
  }

  /** 거래소 손절(포지션 전체 청산 조건부 주문) — 서버가 꺼져도 동작 */
  private async placeStop(px: string) {
    const cy = this.s.cycle!;
    const [r] = await call("POST", "/api/v5/trade/order-algo", {
      instId: this.s.config.instId,
      tdMode: this.s.config.mgnMode,
      side: cy.side === "long" ? "sell" : "buy",
      ordType: "conditional",
      slTriggerPx: px,
      slOrdPx: "-1",
      closeFraction: "1",
      ...(this.posMode === "long_short_mode" ? { posSide: cy.side } : { reduceOnly: true }),
    });
    return r.algoId;
  }

  private async cancelStop(algoId?: string) {
    if (algoId) await call("POST", "/api/v5/trade/cancel-algos", [{ instId: this.s.config.instId, algoId }]).catch(() => {});
  }

  /** 보유 중: 손절 걸기, 봉 마감마다 추적 손절 올리기, 청산되면 사이클 종료 */
  private async manage() {
    const c = this.s.config;
    const cy = this.s.cycle;
    if (!cy) {
      this.s.phase = "waiting";
      return;
    }
    const inst = await this.spec();
    const pos = this.s.position;

    if (!pos) {
      if (cy.hadPos) {
        await this.cancelStop(cy.slAlgoId); // 수동 청산이면 남은 손절 주문 정리
        const pnl = await this.realized(cy.startedAt);
        this.s.stats.cycles++;
        if (pnl > 0) this.s.stats.wins++;
        this.s.stats.pnl += pnl;
        this.s.daily.pnl += pnl;
        this.log("trade", `${SIDE_KO[cy.side]} 청산: 실현 손익 ${pnl >= 0 ? "+" : ""}${pnl.toFixed(2)} USDT (오늘 ${this.s.daily.pnl.toFixed(2)})`);
        return this.endCycle();
      }
      if (Date.now() - cy.startedAt > 120_000) {
        this.log("warn", "진입 체결이 확인되지 않아 사이클을 끝냅니다");
        this.endCycle();
      }
      return;
    }

    if (!cy.hadPos) {
      cy.hadPos = true;
      cy.entry = pos.avg;
      cy.extreme = pos.avg;
      this.log("trade", `체결: ${SIDE_KO[cy.side]} ${contractsToCoin(pos.pos, inst)} ${inst.instId.split("-")[0]} @ ${pos.avg}`);
    }
    if (!cy.slAlgoId) {
      const px = cy.stop ?? stopPrice(cy.entry!, cy.atr, c.slAtr, cy.side, inst.tickSz);
      cy.slAlgoId = await this.placeStop(px);
      cy.stop = px;
      this.log("info", `손절 주문 ${px} (진입가 ${dirOf(cy.side) > 0 ? "-" : "+"} ${c.slAtr}×ATR)`);
    }

    // 추적 손절: 진입한 봉이 끝난 다음 봉부터, 진입 이후 최고(최저)가 - trailAtr×ATR
    const nb = await this.newClosedBar();
    if (!nb) return;
    const { bars, ind } = nb;
    if (bars[bars.length - 1].time <= cy.entryBar) return;
    const since = bars.filter((b) => b.time >= cy.entryBar);
    cy.extreme = cy.side === "long" ? Math.max(cy.extreme!, ...since.map((b) => b.high)) : Math.min(cy.extreme!, ...since.map((b) => b.low));
    const next = Number(roundTo(trailStop(Number(cy.stop), cy.extreme, ind.atr[ind.atr.length - 1], c, cy.side), inst.tickSz));
    if (next === Number(cy.stop)) return;
    const [tk] = await call("GET", `/api/v5/market/ticker?instId=${c.instId}`);
    if (dirOf(cy.side) * (Number(tk.last) - next) <= 0) {
      // 새 손절이 이미 현재가를 넘었으면 바로 시장가 청산
      await call("POST", "/api/v5/trade/close-position", {
        instId: c.instId,
        mgnMode: c.mgnMode,
        ...(this.posMode === "long_short_mode" && { posSide: cy.side }),
      });
      this.log("trade", `추적 손절 ${next}이 현재가 ${tk.last}를 넘어 시장가 청산`);
      return;
    }
    const px = roundTo(next, inst.tickSz);
    const newId = await this.placeStop(px); // 새 손절을 먼저 걸고
    await this.cancelStop(cy.slAlgoId); // 옛 손절 취소 → 손절이 비는 순간 없음
    this.log("info", `추적 손절 ${cy.stop} → ${px}`);
    cy.slAlgoId = newId;
    cy.stop = px;
  }

  private endCycle() {
    this.s.cycle = null;
    this.s.phase = "waiting";
    this.lastReason = "";
  }

  private async realized(since: number) {
    try {
      const rows = await call("GET", `/api/v5/account/positions-history?instType=SWAP&instId=${this.s.config.instId}&limit=5`);
      return rows.filter((r) => Number(r.uTime) >= since).reduce((a, r) => a + Number(r.realizedPnl || r.pnl || 0), 0);
    } catch {
      return 0;
    }
  }
}

const g = globalThis as unknown as { __quantBot?: Bot };

/** 프로세스당 하나. 처음 부를 때 저장된 상태를 읽고 루프를 시작합니다. */
export async function getBot() {
  if (!g.__quantBot) g.__quantBot = new Bot();
  await g.__quantBot.load();
  return g.__quantBot;
}

// ── 과거 봉 ─────────────────────────────
/** 마감된 4H 봉 count개(오래된 순). live = 실거래 공개 시세(키 불필요), 아니면 데모 서버 시세 */
export async function historyBars(instId: string, count: number, live = true) {
  const out: Bar[] = [];
  let after = "";
  while (out.length < count) {
    const p = `/api/v5/market/history-candles?instId=${instId}&bar=${FRAME}&limit=100${after ? `&after=${after}` : ""}`;
    const rows: string[][] = live
      ? ((await (await fetch(`https://www.okx.com${p}`, { cache: "no-store" })).json()).data ?? [])
      : await call<string[]>("GET", p);
    if (!rows.length) break;
    for (const k of rows) if (k[8] === "1") out.push(toBar(k));
    after = rows.at(-1)![0];
    await new Promise((r) => setTimeout(r, 120));
  }
  return out.slice(0, count).reverse();
}

export async function accountLever(instId: string, mgnMode: string) {
  try {
    const rows = await call("GET", `/api/v5/account/leverage-info?instId=${instId}&mgnMode=${mgnMode}`);
    return Number((rows.find((x) => x.posSide === "long") ?? rows[0])?.lever) || 10;
  } catch {
    return 10;
  }
}

export async function instSpec(instId: string): Promise<InstSpec> {
  const [r] = await call("GET", `/api/v5/public/instruments?instType=SWAP&instId=${instId}`);
  if (!r) throw new Error(`종목 없음: ${instId}`);
  return { instId: r.instId, tickSz: r.tickSz, lotSz: r.lotSz, minSz: r.minSz, ctVal: r.ctVal };
}
