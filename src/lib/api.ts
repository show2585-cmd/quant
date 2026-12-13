// 브라우저에서 서버 프록시(/api/okx)를 통해 OKX REST를 호출합니다.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function okx<T = any>(method: "GET" | "POST", path: string, body?: object): Promise<T[]> {
  const res = await fetch("/api/okx", {
    method: "POST",
    headers: { "content-type": "application/json", "x-local-app": "1" },
    body: JSON.stringify({ method, path, body }),
  });
  const json = await res.json();
  if (json.code !== "0") throw new Error(json.data?.[0]?.sMsg || json.msg || `OKX 오류 ${json.code}`);
  return json.data;
}

export type Instrument = { instId: string; tickSz: string; lotSz: string; minSz: string; ctVal: string; ctValCcy: string };

export { decimals, roundTo, floorTo } from "./num";

/** batch-orders는 일부만 실패할 수 있어서 주문별 결과를 돌려줍니다(20개씩 나눠 전송). */
export async function placeBatch(orders: object[]) {
  const failed: string[] = [];
  let ok = 0;
  for (let i = 0; i < orders.length; i += 20) {
    const res = await fetch("/api/okx", {
      method: "POST",
      headers: { "content-type": "application/json", "x-local-app": "1" },
      body: JSON.stringify({ method: "POST", path: "/api/v5/trade/batch-orders", body: orders.slice(i, i + 20) }),
    });
    const json = await res.json();
    const rows: { sCode: string; sMsg: string }[] = json.data ?? [];
    if (!rows.length) failed.push(json.msg || `OKX 오류 ${json.code}`);
    for (const r of rows) {
      if (r.sCode === "0") ok++;
      else failed.push(r.sMsg);
    }
  }
  return { ok, failed };
}
