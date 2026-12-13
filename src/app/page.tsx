"use client";
import dynamic from "next/dynamic";

// 로컬 전용 트레이딩 화면: localStorage 설정을 바로 읽도록 브라우저에서만 렌더링합니다.
const TradeApp = dynamic(() => import("@/components/TradeApp"), { ssr: false });

export default function Page() {
  return <TradeApp />;
}
