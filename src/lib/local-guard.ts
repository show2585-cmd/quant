// 로컬 API(주문·자동매매) 요청이 내 브라우저의 이 앱에서 온 것인지 확인합니다.
//  1) x-local-app 헤더: 다른 사이트가 보낸 요청은 CORS preflight에서 막힙니다.
//  2) Host가 127.0.0.1/localhost: DNS 리바인딩(공격 도메인을 127.0.0.1로 바꿔치기)이면
//     브라우저는 같은 사이트로 보고 헤더를 허용하지만, Host에는 공격 도메인이 남아 여기서 막힙니다.
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

export function isLocalHost(host: string | null) {
  if (!host) return false;
  const name = host.startsWith("[") ? host.slice(0, host.indexOf("]") + 1) : host.split(":")[0];
  return LOCAL_HOSTS.has(name.toLowerCase());
}

/** checkHost=false면 헤더만 확인(보기 전용 배포는 주소가 로컬이 아니므로) */
export function fromLocalApp(req: Request, checkHost: boolean) {
  if (req.headers.get("x-local-app") !== "1") return false;
  return !checkHost || isLocalHost(req.headers.get("host"));
}
