import { okxRequest } from "@/lib/okx-server";
import { TRADING } from "@/lib/mode";
import { fromLocalApp } from "@/lib/local-guard";

const PUBLIC = ["/api/v5/market/", "/api/v5/public/", "/api/v5/rubik/"];

// 브라우저가 호출할 수 있는 OKX 엔드포인트 화이트리스트
const ALLOWED: Record<string, Set<string>> = {
  GET: new Set([
    "/api/v5/market/candles",
    "/api/v5/market/history-candles",
    "/api/v5/public/instruments",
    "/api/v5/account/balance",
    "/api/v5/account/positions",
    "/api/v5/account/config",
    "/api/v5/account/leverage-info",
    "/api/v5/trade/orders-pending",
    "/api/v5/trade/orders-history",
    "/api/v5/market/tickers",
    "/api/v5/public/funding-rate",
    "/api/v5/public/liquidation-orders",
    "/api/v5/rubik/stat/contracts/long-short-account-ratio-contract-top-trader",
    "/api/v5/rubik/stat/contracts/long-short-position-ratio-contract-top-trader",
    "/api/v5/rubik/stat/contracts/long-short-account-ratio-contract",
  ]),
  POST: new Set([
    "/api/v5/trade/order",
    "/api/v5/trade/batch-orders",
    "/api/v5/trade/cancel-batch-orders",
    "/api/v5/trade/cancel-order",
    "/api/v5/trade/amend-order",
    "/api/v5/trade/close-position",
    "/api/v5/account/set-leverage",
  ]),
};

export async function POST(req: Request) {
  // 다른 사이트·DNS 리바인딩 차단(local-guard.ts). 주문 모드(내 PC)에선 Host도 확인
  if (!fromLocalApp(req, TRADING)) {
    return Response.json({ code: "-1", msg: "forbidden" }, { status: 403 });
  }
  const { method, path, body } = await req.json();
  // 보기 전용 모드: 키가 필요 없는 공개 시세 GET만
  const viewOnlyOk = (p: string) => method === "GET" && PUBLIC.some((x) => p.startsWith(x));
  if (typeof path !== "string" || !ALLOWED[method]?.has(path.split("?")[0]) || (!TRADING && !viewOnlyOk(path))) {
    return Response.json({ code: "-1", msg: `허용되지 않은 요청: ${method} ${path}` }, { status: 403 });
  }
  try {
    if (path.startsWith("/api/v5/rubik/")) return Response.json(await rubik(path));
    // 데모 서버는 과거 캔들이 2022년 무렵까지만 있어서, 과거 캔들은 실거래 공개 시세로 받습니다(키 불필요, 가격 동일).
    if (path.startsWith("/api/v5/market/history-candles")) {
      const live = await fetch(`https://www.okx.com${path}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null);
      if (live?.code === "0" && live.data?.length) return Response.json(live);
    }
    return Response.json(await okxRequest(method, path, body));
  } catch (e) {
    return Response.json({ code: "-1", msg: (e as Error).message }, { status: 500 });
  }
}

// 통계(rubik) API는 요청 제한이 빡빡해서(2초에 5회) 60초 캐시 + 순차 호출합니다.
const rubikCache = new Map<string, { at: number; json: unknown }>();
let rubikChain: Promise<unknown> = Promise.resolve();

function rubik(path: string) {
  const hit = rubikCache.get(path);
  if (hit && Date.now() - hit.at < 60_000) return Promise.resolve(hit.json);
  const job = rubikChain.then(async () => {
    const again = rubikCache.get(path);
    if (again && Date.now() - again.at < 60_000) return again.json;
    const json = await okxRequest("GET", path);
    if (json.code === "0") rubikCache.set(path, { at: Date.now(), json });
    await new Promise((r) => setTimeout(r, 450));
    return json;
  });
  rubikChain = job.catch(() => {});
  return job;
}
