const test = require('node:test'); const assert = require('node:assert');
const ind = require('../.test-build/indicators.js');
const { TimeMap, positionPoints, movePoint } = require('../.test-build/drawings.js');
const close = (v) => Math.round(v * 1e6) / 1e6;

test('sma / ema basics', () => {
  assert.deepStrictEqual(ind.sma([1, 2, 3, 4], 2).map(close).slice(1), [1.5, 2.5, 3.5]);
  const e = ind.ema([1, 2, 3, 4, 5], 3); // 첫 값 = 앞 3개 평균 2, 이후 k=0.5
  assert.deepStrictEqual(e.slice(2).map(close), [2, 3, 4]);
});
test('rsi: only gains = 100, only losses = 0', () => {
  const up = Array.from({ length: 30 }, (_, i) => 100 + i);
  assert.strictEqual(ind.rsi(up, 14).at(-1), 100);
  const dn = Array.from({ length: 30 }, (_, i) => 100 - i);
  assert.strictEqual(close(ind.rsi(dn, 14).at(-1)), 0);
});
// 기본 EMA 200이 값을 내려면 200봉 이상 필요(차트는 600봉을 받음)
test('every indicator computes on 300 bars without NaN output', () => {
  const bars = Array.from({ length: 300 }, (_, i) => {
    const c = 100 + Math.sin(i / 5) * 10 + i * 0.1;
    return { time: 1700000000 + i * 60, open: c - 0.5, high: c + 1, low: c - 1, close: c, volume: 10 + (i % 7) };
  });
  for (const def of ind.INDICATORS) {
    const out = def.compute(bars, ind.defaultParams(def), 60);
    for (const o of def.outputs) {
      const pts = out[o.key];
      assert.ok(pts.length > 50, `${def.id}.${o.key} has ${pts.length} points`);
      assert.ok(pts.every((p) => Number.isFinite(p.value)), `${def.id}.${o.key} finite`);
      for (let i = 1; i < pts.length; i++) assert.ok(pts[i].time > pts[i - 1].time, `${def.id}.${o.key} sorted`);
    }
  }
});
test('ichimoku span is shifted into the future', () => {
  const bars = Array.from({ length: 100 }, (_, i) => ({ time: i * 60, open: 1, high: 2, low: 0, close: 1, volume: 1 }));
  const def = ind.INDICATORS.find((d) => d.id === 'ichimoku');
  const out = def.compute(bars, ind.defaultParams(def), 60);
  assert.strictEqual(out.spanA.at(-1).time, 99 * 60 + 25 * 60);
});
test('TimeMap maps times <-> logical including future', () => {
  const m = new TimeMap([0, 60, 120], 60);
  assert.strictEqual(m.toLogical(60), 1);
  assert.strictEqual(m.toLogical(90), 1.5);
  assert.strictEqual(m.toLogical(240), 4);
  assert.strictEqual(m.toTime(4), 240);
  assert.strictEqual(m.toTime(-1), -60);
});
test('position tool: stop mirrors target, entry drag moves tp/sl together', () => {
  const pts = positionPoints({ t: 0, p: 100 }, { t: 60, p: 110 });
  assert.deepStrictEqual(pts[2], { t: 60, p: 90 });
  const moved = movePoint({ id: 'x', type: 'position', pts }, 0, { t: 0, p: 105 });
  assert.deepStrictEqual(moved.map((x) => x.p), [105, 115, 95]);
});

const { INDICATORS, withDefaultIndicators } = require("../.test-build/indicators.js");

test("EMA 기본: 저장된 다른 지표는 두고 EMA 50·200을 켬, 예전 한 줄 EMA는 교체", () => {
  const out = withDefaultIndicators([{ id: "rsi", params: { n: 14 } }, { id: "ema", params: { n: 21 } }]);
  assert.deepEqual(out, [{ id: "rsi", params: { n: 14 } }, { id: "ema", params: { n1: 50, n2: 200 } }]);
});

test("EMA 두 줄 계산, 예전 설정(n)도 읽음", () => {
  const def = INDICATORS.find((d) => d.id === "ema");
  const bars = Array.from({ length: 300 }, (_, i) => ({ time: i * 60, open: i, high: i + 1, low: i - 1, close: i, volume: 1 }));
  const r = def.compute(bars, { n1: 50, n2: 200 });
  assert.ok(r.ema1.length > 0 && r.ema2.length > 0);
  assert.ok(r.ema1.at(-1).value > r.ema2.at(-1).value); // 상승 추세면 짧은 EMA가 위
  const old = def.compute(bars, { n: 50 });
  assert.equal(old.ema1.at(-1).value, r.ema1.at(-1).value);
});
