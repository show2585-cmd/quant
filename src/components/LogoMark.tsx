/** Q 모노그램(열린 링 + 캔들 꼬리). 앱 아이콘·파비콘과 같은 마크 */
export function LogoMark({ size = 20 }: { size?: number }) {
  return (
    <svg className="logo-mark" width={size} height={size} viewBox="24 24 60 60" aria-hidden>
      <defs>
        <linearGradient id="logo-gold" gradientUnits="userSpaceOnUse" x1="0" y1="56" x2="0" y2="86">
          <stop offset="0" stopColor="#F3C566" />
          <stop offset="1" stopColor="#D98E2B" />
        </linearGradient>
      </defs>
      <path d="M58.6,67.2 A20,20 0 1,1 69.2,57.4" stroke="#EFE9DC" strokeWidth="8" fill="none" />
      <path d="M71,58 V84" stroke="url(#logo-gold)" strokeWidth="2.4" strokeLinecap="round" />
      <rect x="66" y="64" width="10" height="13" rx="2" fill="url(#logo-gold)" />
    </svg>
  );
}
