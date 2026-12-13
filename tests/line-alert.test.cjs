const test = require("node:test");
const assert = require("node:assert");
const { lineValueAt, touched, checkLines, COOLDOWN_MS } = require("../.test-build/line-alert.js");

const flat = (p) => ({ kind: "resistance", a: { t: 0, p }, b: { t: 3600, p }, label: "저항 3회", touches: 3 });
const rising = { kind: "trendUp", a: { t: 0, p: 100 }, b: { t: 100, p: 200 }, label: "상승 빗각(지지) 3회", touches: 3 };

test("선 가격: 수평선은 그대로, 추세선은 두 점을 이은 직선을 연장", () => {
  assert.equal(lineValueAt(flat(50000), 99999), 50000);
  assert.equal(lineValueAt(rising, 50), 150);
  assert.equal(lineValueAt(rising, 200), 300); // b 이후로 연장
});

test("터치: 허용 거리 안이거나, 직전→지금 사이에 선을 건넘", () => {
  assert.ok(touched(null, 100.4, 100, 0.5));
  assert.ok(!touched(null, 101, 100, 0.5));
  assert.ok(touched(98, 102, 100, 0.5)); // 아래→위로 건넘
  assert.ok(touched(102, 98, 100, 0.5)); // 위→아래로 건넘
  assert.ok(!touched(101, 102, 100, 0.5)); // 같은 쪽
});

test("같은 선은 쿨다운 동안 한 번만 알림", () => {
  const last = new Map();
  const lines = [flat(50000)];
  assert.equal(checkLines(lines, 49990, 50001, 0, last).length, 1);
  assert.equal(checkLines(lines, 49990, 50001, 60_000, last).length, 0);
  assert.equal(checkLines(lines, 49990, 50001, COOLDOWN_MS + 1, last).length, 1);
});

test("멀리 떨어진 선은 알리지 않음", () => {
  const last = new Map();
  assert.equal(checkLines([flat(50000)], 48000, 48010, 0, last).length, 0);
});
