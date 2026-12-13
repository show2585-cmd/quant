const test = require("node:test");
const assert = require("node:assert");
const { technicalRating, label } = require("../.test-build/ta.js");

const series = (n, f) => Array.from({ length: n }, (_, i) => {
  const c = f(i);
  return { time: i * 60, open: c - 0.5, high: c + 1, low: c - 1, close: c, volume: 100 };
});

test("꾸준한 상승 추세는 이동평균이 매수(지연 없는 Hull MA는 가격과 같아 중립)", () => {
  const r = technicalRating(series(300, (i) => 100 + i));
  assert.strictEqual(r.ma.sell, 0);
  assert.deepStrictEqual(r.ma.rows.filter((x) => x.signal !== 1).map((x) => x.name), ["Hull MA (9)"]);
  assert.ok(r.summary > 0.1, `summary ${r.summary}`);
});

test("꾸준한 하락 추세는 매도 쪽", () => {
  const r = technicalRating(series(300, (i) => 1000 - i));
  assert.strictEqual(r.ma.buy, 0);
  assert.ok(r.summary < -0.1, `summary ${r.summary}`);
});

test("봉이 적으면 계산 불가 지표는 제외(값 NaN)하고 죽지 않음", () => {
  const r = technicalRating(series(40, (i) => 100 + Math.sin(i)));
  const sma200 = r.ma.rows.find((x) => x.name === "SMA (200)");
  assert.ok(Number.isNaN(sma200.value));
  assert.strictEqual(r.ma.buy + r.ma.sell + r.ma.neutral, r.ma.rows.filter((x) => isFinite(x.value)).length);
});

test("점수 문구 경계", () => {
  assert.strictEqual(label(0.6), "적극 매수");
  assert.strictEqual(label(0.2), "매수");
  assert.strictEqual(label(0), "중립");
  assert.strictEqual(label(-0.2), "매도");
  assert.strictEqual(label(-0.6), "적극 매도");
});
