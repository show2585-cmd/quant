import { connection } from "next/server";
import { TRADING } from "@/lib/mode";
import { accountLever, getBot, historyBars, instSpec } from "@/lib/server/bot";
import { backtest, DEFAULT_BOT_CONFIG, validateConfig, type BotConfig } from "@/lib/bot-logic";

// /api/okx와 같은 이유로 커스텀 헤더를 요구합니다(다른 사이트에서 호출 차단).
const local = (req: Request) => req.headers.get("x-local-app") === "1";
const deny = () => Response.json({ error: "forbidden" }, { status: 403 });
// 보기 전용 모드(배포)에서는 자동매매 API가 없는 것처럼 404
const off = () => new Response(null, { status: 404 });

export async function GET(req: Request) {
  await connection();
  if (!TRADING) return off();
  if (!local(req)) return deny();
  const bot = await getBot();
  return Response.json({ ...bot.s, demo: process.env.NEXT_PUBLIC_OKX_DEMO === "1" });
}

export async function POST(req: Request) {
  if (!TRADING) return off();
  if (!local(req)) return deny();
  const { action, config, days, source } = (await req.json()) as { action: string; config?: BotConfig; days?: number; source?: "live" | "demo" };
  const bot = await getBot();
  const cfg = { ...DEFAULT_BOT_CONFIG, ...config };
  try {
    switch (action) {
      case "start":
        await bot.start(cfg);
        break;
      case "stop":
        await bot.stop();
        break;
      case "config":
        await bot.setConfig(cfg);
        break;
      case "clearLog":
        bot.clearLog();
        break;
      case "backtest": {
        const err = validateConfig(cfg);
        if (err) throw new Error(err);
        const d = Math.min(Math.max(Number(days) || 365, 30), 1460);
        // 4H 봉 = 하루 6개. 앞쪽 600개(100일)는 지표 준비용
        const [inst, lever, bars] = [await instSpec(cfg.instId), await accountLever(cfg.instId, cfg.mgnMode), await historyBars(cfg.instId, d * 6 + 600, source !== "demo")];
        if (bars.length < 400) throw new Error(`과거 봉이 부족합니다(${bars.length}개)`);
        const from = Math.max(bars[Math.min(600, bars.length - 1)].time, Date.now() / 1000 - d * 86400);
        return Response.json({ lever, bars: bars.length, result: backtest(bars, inst, lever, cfg, from) });
      }
      default:
        throw new Error(`알 수 없는 동작: ${action}`);
    }
    return Response.json({ ...bot.s, demo: process.env.NEXT_PUBLIC_OKX_DEMO === "1" });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
