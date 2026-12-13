const test = require("node:test");
const assert = require("node:assert");
const { isLocalHost, fromLocalApp } = require("../.test-build/local-guard.js");

const req = (headers) => new Request("http://127.0.0.1:3000/api/okx", { method: "POST", headers });

test("로컬 주소만 허용(포트 무관)", () => {
  for (const h of ["127.0.0.1:3000", "localhost:3000", "LOCALHOST", "[::1]:3000", "127.0.0.1"]) assert.ok(isLocalHost(h), h);
  for (const h of ["evil.com:3000", "127.0.0.1.evil.com", "localhost.evil.com:3000", "", null]) assert.ok(!isLocalHost(h), String(h));
});

test("주문 모드: 헤더와 Host 둘 다 맞아야 통과(DNS 리바인딩 차단)", () => {
  assert.ok(fromLocalApp(req({ "x-local-app": "1", host: "127.0.0.1:3000" }), true));
  assert.ok(!fromLocalApp(req({ "x-local-app": "1", host: "rebind.evil.com:3000" }), true));
  assert.ok(!fromLocalApp(req({ host: "127.0.0.1:3000" }), true));
});

test("보기 전용 배포: Host는 보지 않음", () => {
  assert.ok(fromLocalApp(req({ "x-local-app": "1", host: "quant-rose.vercel.app" }), false));
});
