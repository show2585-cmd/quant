import { LoaderCircle } from "lucide-react";

/** 데이터를 기다리는 동안 보여 주는 공통 로딩 표시 */
export function Loading({ text = "불러오는 중", className = "" }: { text?: string; className?: string }) {
  return (
    <div className={`loading ${className}`} role="status">
      <LoaderCircle className="spin" size={14} />
      <span>{text}</span>
    </div>
  );
}
