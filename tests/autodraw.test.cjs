const test = require("node:test");
const assert = require("node:assert");
const { analyze, pivots } = require("../.test-build/autodraw.js");

const mk = (n, f) => Array.from({ length: n }, (_, i) => {
  const c = f(i);
  return { time: i * 3600, open: c, high: c + 5, low: c - 5, close: c, volume: 1 };
});

test("피벗: 사인파의 고점·저점을 찾음", () => {
  const { highs, lows } = pivots(mk(200, (i) => 100 + Math.sin(i / 5) * 20), 3);
  assert.ok(highs.length >= 5 && lows.length >= 5);
  for (const h of highs) assert.ok(h.p > 115);
  for (const l of lows) assert.ok(l.p < 85);
});

test("상승 채널: 상승 빗각(지지)과 평행 채널, 지지선이 저점들을 지남", () => {
  const f = (i) => 1000 + i * 2 + Math.sin(i / 6) * 40;
  const bars = mk(300, f);
  const lines = analyze(bars);
  const up = lines.find((l) => l.kind === "trendUp" && l.label.includes("지지"));
  assert.ok(up, JSON.stringify(lines.map((l) => l.label)));
  assert.ok(up.touches >= 3);
  // 선은 마지막 봉에서 현재 저점 부근(채널 하단)
  const last = bars.at(-1);
  assert.ok(up.b.p <= last.close + 1 && up.b.p > last.close - 120, `${up.b.p} vs ${last.close}`);
  assert.ok(lines.some((l) => l.kind === "channel"));
});

test("하락 추세에서는 하락 빗각(저항)", () => {
  const lines = analyze(mk(300, (i) => 3000 - i * 2 + Math.sin(i / 6) * 40));
  assert.ok(lines.some((l) => l.kind === "trendDown" && l.label.includes("저항")));
});

test("박스권: 위 저항·아래 지지 수평선", () => {
  const lines = analyze(mk(300, (i) => 500 + Math.sin(i / 8) * 50));
  const r = lines.find((l) => l.kind === "resistance");
  const s = lines.find((l) => l.kind === "support");
  assert.ok(r && s);
  assert.ok(Math.abs(r.a.p - 555) < 10, `저항 ${r.a.p}`);
  assert.ok(Math.abs(s.a.p - 445) < 10, `지지 ${s.a.p}`);
});

test("봉이 적으면 그리지 않음", () => assert.deepStrictEqual(analyze(mk(20, () => 1)), []));
