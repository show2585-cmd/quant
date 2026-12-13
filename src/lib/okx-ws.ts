// OKX 공개 WebSocket: 자동 재연결, ping, 채널별 구독 관리
type Arg = { channel: string; instId?: string; instType?: string };
const keyOf = (a: Arg) => `${a.channel}:${a.instId ?? a.instType ?? ""}`;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type WsMessage = { arg: Arg; action?: string; data: any[] };
type Handler = (msg: WsMessage) => void;

const HOST = process.env.NEXT_PUBLIC_OKX_DEMO === "1" ? "wss://wspap.okx.com:8443" : "wss://ws.okx.com:8443";

class OkxSocket {
  private ws?: WebSocket;
  private subs = new Map<string, { arg: Arg; handlers: Set<Handler> }>();
  private pingTimer?: ReturnType<typeof setInterval>;
  private retry = 0;

  constructor(private url: string) {}

  subscribe(arg: Arg, handler: Handler) {
    const key = keyOf(arg);
    let sub = this.subs.get(key);
    if (!sub) {
      sub = { arg, handlers: new Set() };
      this.subs.set(key, sub);
      this.send({ op: "subscribe", args: [arg] });
    }
    sub.handlers.add(handler);
    this.connect();
    return () => {
      sub.handlers.delete(handler);
      if (sub.handlers.size === 0) {
        this.subs.delete(key);
        this.send({ op: "unsubscribe", args: [arg] });
      }
    };
  }

  /** 오더북 시퀀스가 어긋났을 때 스냅샷을 다시 받습니다. */
  resubscribe(arg: Arg) {
    this.send({ op: "unsubscribe", args: [arg] });
    this.send({ op: "subscribe", args: [arg] });
  }

  private send(msg: object) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private connect() {
    if (this.ws) return;
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      const args = [...this.subs.values()].map((s) => s.arg);
      if (args.length) ws.send(JSON.stringify({ op: "subscribe", args }));
      this.pingTimer = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send("ping"), 25000);
    };
    ws.onmessage = (e) => {
      if (e.data === "pong") return;
      const msg = JSON.parse(e.data);
      if (msg.event === "error") console.warn("[okx-ws]", msg);
      if (!msg.arg || !msg.data) return;
      this.subs.get(keyOf(msg.arg))?.handlers.forEach((h) => h(msg));
    };
    ws.onclose = () => {
      clearInterval(this.pingTimer);
      this.ws = undefined;
      if (this.subs.size) setTimeout(() => this.connect(), Math.min(1000 * 2 ** this.retry++, 15000));
    };
  }
}

let publicWs: OkxSocket | undefined;
let businessWs: OkxSocket | undefined;
/** tickers, books, trades 등 */
export const publicSocket = () => (publicWs ??= new OkxSocket(`${HOST}/ws/v5/public`));
/** 캔들 채널은 business 엔드포인트에 있습니다. */
export const businessSocket = () => (businessWs ??= new OkxSocket(`${HOST}/ws/v5/business`));
