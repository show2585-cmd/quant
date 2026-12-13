// 서버 전용: OKX REST 요청에 서명합니다. API 키는 브라우저로 절대 나가지 않습니다.
import crypto from "node:crypto";

const BASE = "https://www.okx.com";

export async function okxRequest(method: "GET" | "POST", path: string, body?: unknown) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (process.env.NEXT_PUBLIC_OKX_DEMO === "1") headers["x-simulated-trading"] = "1";

  const bodyStr = body ? JSON.stringify(body) : "";
  const isPublic = ["/api/v5/market/", "/api/v5/public/", "/api/v5/rubik/"].some((p) => path.startsWith(p));

  if (!isPublic) {
    const { OKX_API_KEY: key, OKX_SECRET_KEY: secret, OKX_PASSPHRASE: passphrase } = process.env;
    if (!key || !secret || !passphrase) {
      throw new Error("API 키 없음: .env.local에 OKX_API_KEY / OKX_SECRET_KEY / OKX_PASSPHRASE를 설정하세요");
    }
    const ts = new Date().toISOString();
    const sign = crypto.createHmac("sha256", secret).update(ts + method + path + bodyStr).digest("base64");
    headers["OK-ACCESS-KEY"] = key;
    headers["OK-ACCESS-SIGN"] = sign;
    headers["OK-ACCESS-TIMESTAMP"] = ts;
    headers["OK-ACCESS-PASSPHRASE"] = passphrase;
  }

  const res = await fetch(BASE + path, { method, headers, body: bodyStr || undefined, cache: "no-store" });
  return res.json();
}
