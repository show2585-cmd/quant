const test = require("node:test");
const assert = require("node:assert");
const { plan, evaluate, backtest, trailStop, inBlackout, validateConfig, DEFAULT_BOT_CONFIG } = require("../.test-build/bot-logic.js");

const inst = { instId: "BTC-USDT-SWAP", tickSz: "0.1", lotSz: "0.01", minSz: "0.01", ctVal: "0.01" };
const cfg = DEFAULT_BOT_CONFIG;
const H4 = 4 * 3600;

test("기본 설정은 유효, 잘못된 값은 거부", () => {
  assert.strictEqual(validateConfig(cfg), null);
  assert.ok(validateConfig({ ...cfg, trailAtr: 0 }));
  assert.ok(validateConfig({ ...cfg, instId: "BTC-USDT" }));
});

test("롱 계획: 손절 = 진입가 - 2ATR, 손절 시 손실 ≤ riskUsdt, 증거금 ≤ budget", () => {
  const p = plan(50000, 500, 10, inst, cfg, "long");
  assert.strictEqual(+p.sl, 49000);
  assert.ok(p.maxLoss <= cfg.riskUsdt + 1e-9 && p.maxLoss > cfg.riskUsdt * 0.9, `maxLoss ${p.maxLoss}`);
  assert.ok(p.margin <= cfg.budget + 1e-9);
});

test("숏 계획: 손절 = 진입가 + 2ATR", () => {
  const p = plan(50000, 500, 10, inst, cfg, "short");
  assert.strictEqual(+p.sl, 51000);
  assert.ok(p.maxLoss <= cfg.riskUsdt + 1e-9);
});

test("증거금 한도가 수량을 묶음, 너무 작으면 null", () => {
  const p = plan(50000, 500, 1, inst, { ...cfg, budget: 50, riskUsdt: 1000 }, "long");
  assert.ok(p.margin <= 50 + 1e-9);
  assert.strictEqual(plan(50000, 500, 1, inst, { ...cfg, riskUsdt: 0.01 }, "long"), null);
});

test("추적 손절은 유리한 쪽으로만 움직임", () => {
  assert.strictEqual(trailStop(90, 120, 5, cfg, "long"), 105);
  assert.strictEqual(trailStop(105, 110, 5, cfg, "long"), 105); // 고점이 낮아져도 그대로
  assert.strictEqual(trailStop(110, 80, 5, cfg, "short"), 95);
  assert.strictEqual(trailStop(95, 90, 5, cfg, "short"), 95);
});

test("경제 일정 회피 구간: 1시간 전 ~ 30분 후", () => {
  const ev = 10 * 3600_000;
  assert.ok(inBlackout(ev - 59 * 60_000, [ev]));
  assert.ok(inBlackout(ev + 29 * 60_000, [ev]));
  assert.ok(!inBlackout(ev - 61 * 60_000, [ev]));
  assert.ok(!inBlackout(ev + 31 * 60_000, [ev]));
});

// 4H 봉 생성. 고저 폭은 고정값이라 가격을 뒤집어도 같은 모양
const mk = (n, f, vol = () => 100) =>
  Array.from({ length: n }, (_, i) => {
    const c = f(i);
    const o = i ? f(i - 1) : c;
    return { time: i * H4, open: o, high: Math.max(o, c) + 20, low: Math.min(o, c) - 20, close: c, volume: vol(i) };
  });
const N = 700;
const upTrend = (i) => 10000 + i * 15 + Math.sin(i / 3) * 30 + (i === N - 1 ? 200 : 0); // 마지막 봉 급등 돌파
const spike = (i) => (i === N - 1 ? 300 : 100);

test("돌파 신호: 일봉 위·정배열·20봉 돌파·ADX·거래량 모두 맞으면 롱", () => {
  const s = evaluate(mk(N, upTrend, spike), cfg);
  assert.deepStrictEqual(s.checks.map((c) => c.long), [true, true, true, true], JSON.stringify(s.checks));
  assert.strictEqual(s.side, "long");
  assert.ok(s.ok);
});

test("돌파 신호: 거래량이 약하면(④) 진입 안 함", () => {
  const s = evaluate(mk(N, upTrend), cfg);
  assert.strictEqual(s.ok, false);
  assert.strictEqual(s.checks[3].long, false);
});

test("돌파 신호: 가격을 뒤집으면 숏, 롱만 설정이면 진입 안 함", () => {
  const bars = mk(N, (i) => 40000 - upTrend(i), spike);
  const s = evaluate(bars, cfg);
  assert.strictEqual(s.side, "short");
  assert.ok(s.ok);
  const l = evaluate(bars, { ...cfg, direction: "long" });
  assert.strictEqual(l.ok, false);
});

test("슈퍼트렌드 신호: 하락 후 급반등 전환 + EMA200 위면 롱", () => {
  const f = (i) => (i < 600 ? 10000 + i * 10 : 16000 - (i - 600) * 40 + (i === N - 1 ? 2500 : 0));
  const s = evaluate(mk(N, f), { ...cfg, signal: "supertrend" });
  assert.strictEqual(s.checks[0].long, true, JSON.stringify(s.checks));
});

test("백테스트: 추세장에서 거래가 생기고, 손익 합계·손실 한도가 맞고, 숏은 롱과 대칭", () => {
  // 계단식 상승: 횡보 후 거래량 실린 돌파가 반복
  const step = (i) => 10000 + Math.floor(i / 40) * 400 + (i % 40) * 2 + Math.sin(i) * 15;
  const vol = (i) => (i % 40 === 0 ? 400 : 100);
  const big = { ...cfg, budget: 1e9 }; // 가격대가 달라도 수량이 같도록 증거금 한도는 풀어 둠
  const L = backtest(mk(2000, step, vol), inst, 10, big);
  assert.ok(L.trades.length > 0, "거래 없음");
  assert.ok(L.trades.every((t) => t.side === "long"));
  assert.ok(Math.abs(L.trades.reduce((a, t) => a + t.pnl, 0) - L.pnl) < 1e-6);
  for (const t of L.trades) assert.ok(t.pnl >= -cfg.riskUsdt * 1.2, `손실이 한도를 크게 넘음 ${t.pnl}`);
  const S = backtest(mk(2000, (i) => 40000 - step(i), vol), inst, 10, big);
  assert.strictEqual(S.trades.length, L.trades.length);
  assert.ok(S.trades.every((t) => t.side === "short"));
  assert.ok(Math.abs(S.pnl - L.pnl) < Math.abs(L.pnl) * 0.1 + 1, `롱 ${L.pnl} / 숏 ${S.pnl}`);
});
