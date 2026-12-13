// 1 = 주문·계정 조회·자동매매를 켭니다(내 맥북 전용). 없으면 공개 시세만 보는 보기 전용 모드(Vercel 배포용).
export const TRADING = process.env.NEXT_PUBLIC_TRADING === "1";
