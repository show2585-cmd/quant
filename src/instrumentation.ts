// 서버가 켜질 때 자동매매 엔진을 띄웁니다(켜져 있던 상태면 이어서 실행). 보기 전용 모드에서는 띄우지 않습니다.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NEXT_PUBLIC_TRADING === "1") {
    const { getBot } = await import("@/lib/server/bot");
    await getBot();
  }
}
