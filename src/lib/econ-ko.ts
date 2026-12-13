// ForexFactory 영문 일정 이름을 한국어로 옮깁니다. 사전에 없으면 원문을 그대로 둡니다.

export const COUNTRY_KO: Record<string, { flag: string; name: string }> = {
  USD: { flag: "🇺🇸", name: "미국" },
  EUR: { flag: "🇪🇺", name: "유로존" },
  JPY: { flag: "🇯🇵", name: "일본" },
  GBP: { flag: "🇬🇧", name: "영국" },
  CNY: { flag: "🇨🇳", name: "중국" },
  AUD: { flag: "🇦🇺", name: "호주" },
  CAD: { flag: "🇨🇦", name: "캐나다" },
  CHF: { flag: "🇨🇭", name: "스위스" },
  NZD: { flag: "🇳🇿", name: "뉴질랜드" },
};

const TERMS: Record<string, string> = {
  "CPI": "소비자물가(CPI)",
  "Core CPI": "근원 CPI",
  "PPI": "생산자물가(PPI)",
  "Core PPI": "근원 PPI",
  "PCE Price Index": "PCE 물가지수",
  "Core PCE Price Index": "근원 PCE 물가지수",
  "Federal Funds Rate": "기준금리 결정",
  "FOMC Statement": "FOMC 성명서",
  "FOMC Press Conference": "FOMC 기자회견",
  "FOMC Economic Projections": "FOMC 경제전망(점도표)",
  "FOMC Meeting Minutes": "FOMC 의사록",
  "Non-Farm Employment Change": "비농업 고용(NFP)",
  "ADP Non-Farm Employment Change": "ADP 민간고용",
  "ADP Weekly Employment Change": "ADP 주간 고용 변화",
  "Unemployment Rate": "실업률",
  "Quarterly Unemployment Rate": "분기 실업률",
  "Unemployment Claims": "신규 실업수당 청구",
  "Average Hourly Earnings": "평균 시간당 임금",
  "JOLTS Job Openings": "JOLTS 구인건수",
  "Employment Change": "고용 변화",
  "GDP": "GDP",
  "GDP Price Index": "GDP 물가지수",
  "Retail Sales": "소매판매",
  "Core Retail Sales": "근원 소매판매",
  "ISM Manufacturing PMI": "ISM 제조업 PMI",
  "ISM Services PMI": "ISM 서비스업 PMI",
  "Manufacturing PMI": "제조업 PMI",
  "Services PMI": "서비스업 PMI",
  "UoM Consumer Sentiment": "미시간대 소비자심리",
  "UoM Inflation Expectations": "미시간대 기대인플레이션",
  "CB Consumer Confidence": "컨퍼런스보드 소비자신뢰",
  "CB Leading Index": "컨퍼런스보드 경기선행지수",
  "Consumer Inflation Expectations": "소비자 기대인플레이션",
  "Consumer Credit": "소비자 신용",
  "Crude Oil Inventories": "원유 재고",
  "Natural Gas Storage": "천연가스 재고",
  "API Weekly Statistical Bulletin": "API 주간 원유 재고",
  "Trade Balance": "무역수지",
  "Goods Trade Balance": "상품 무역수지",
  "USD-Denominated Trade Balance": "달러 표시 무역수지",
  "Current Account": "경상수지",
  "Federal Budget Balance": "연방 재정수지",
  "Industrial Production": "산업생산",
  "Manufacturing Production": "제조업 생산",
  "Manufacturing Sales": "제조업 판매",
  "Factory Orders": "공장 주문",
  "Durable Goods Orders": "내구재 주문",
  "Core Durable Goods Orders": "근원 내구재 주문",
  "Wholesale Inventories": "도매 재고",
  "Building Permits": "건축 허가",
  "Housing Starts": "주택 착공",
  "Existing Home Sales": "기존주택 판매",
  "New Home Sales": "신규주택 판매",
  "Construction Output": "건설 생산",
  "Nonfarm Productivity": "비농업 생산성",
  "Unit Labor Costs": "단위노동비용",
  "NFIB Small Business Index": "NFIB 소기업 낙관지수",
  "Empire State Manufacturing Index": "뉴욕주 제조업지수",
  "Philly Fed Manufacturing Index": "필라델피아 연은 제조업지수",
  "10-y Bond Auction": "10년물 국채 입찰",
  "30-y Bond Auction": "30년물 국채 입찰",
  "M2 Money Stock": "M2 통화량",
  "Bank Lending": "은행 대출",
  "Leading Indicators": "경기선행지수",
  "Economy Watchers Sentiment": "경기관측 조사",
  "Household Spending": "가계 지출",
  "Average Cash Earnings": "평균 현금 수입",
  "Machine Tool Orders": "공작기계 수주",
  "Foreign Currency Reserves": "외환보유액",
  "Cash Rate": "기준금리 결정",
  "Official Cash Rate": "기준금리 결정",
  "Overnight Rate": "기준금리 결정",
  "SNB Policy Rate": "기준금리 결정",
  "Main Refinancing Rate": "기준금리 결정",
  "Official Bank Rate": "기준금리 결정",
  "BOJ Policy Rate": "기준금리 결정",
  "SNB Monetary Policy Assessment": "SNB 통화정책 평가",
  "Sentix Investor Confidence": "Sentix 투자자신뢰",
  "RICS House Price Balance": "RICS 주택가격",
  "Lloyds HPI": "Lloyds 주택가격",
  "BRC Retail Sales Monitor": "BRC 소매판매",
  "Index of Services": "서비스업 지수",
  "NAB Business Confidence": "NAB 기업신뢰",
  "ANZ Job Advertisements": "ANZ 구인광고",
  "Visitor Arrivals": "방문객 수",
  "BusinessNZ Manufacturing Index": "BusinessNZ 제조업지수",
  "BSI Manufacturing Index": "BSI 제조업지수",
  "Mid-Year Economic and Fiscal Outlook": "연중 경제·재정 전망",
  "ECOFIN Meetings": "EU 재무장관 회의",
  "Eurogroup Meetings": "유로그룹 회의",
  "Bank Holiday": "은행 휴일",
};

const PREFIX: [string, string][] = [
  ["German ", "독일 "], ["French ", "프랑스 "], ["Italian ", "이탈리아 "], ["Spanish ", "스페인 "],
];
const STAGE: [string, string][] = [
  ["Prelim ", "예비"], ["Flash ", "속보"], ["Advance ", "속보"], ["Final ", "확정"], ["Revised ", "수정"],
];
const SUFFIX: [string, string][] = [
  [" m/m", "전월비"], [" y/y", "전년비"], [" q/q", "전분기비"], [" 3m/3m", "3개월비"],
];
const PEOPLE: [RegExp, string][] = [
  [/^FOMC Member /, "FOMC 위원 "],
  [/^Fed Chair /, "연준 의장 "],
  [/^Treasury Sec /, "미 재무장관 "],
  [/^BOE Gov /, "영란은행 총재 "],
  [/^BOJ Gov /, "일본은행 총재 "],
  [/^BOC Gov /, "캐나다은행 총재 "],
  [/^RBA Gov /, "호주중앙은행 총재 "],
  [/^SNB Chairman /, "스위스중앙은행 총재 "],
  [/^ECB President-Designate /, "ECB 차기 총재 "],
  [/^ECB President /, "ECB 총재 "],
  [/^German Buba President /, "독일 분데스방크 총재 "],
  [/^MPC Member /, "영란은행 MPC 위원 "],
];

/** 영문 일정 이름 → 한국어. 모르는 이름은 원문 그대로. */
export function titleKo(title: string): string {
  let t = title.trim();

  const speak = t.match(/^(.*) Speaks$/);
  if (speak) {
    let who = speak[1];
    for (const [re, ko] of PEOPLE) who = who.replace(re, ko);
    return `${who} 연설`;
  }
  const bank = t.match(/^(\w+) (Rate Statement|Press Conference|Monetary Policy Statement|Monetary Policy Report)$/);
  if (bank && bank[1] !== "FOMC") {
    const what = { "Rate Statement": "금리 성명", "Press Conference": "기자회견", "Monetary Policy Statement": "통화정책 보고서", "Monetary Policy Report": "통화정책 보고서" }[bank[2]];
    return `${bank[1]} ${what}`;
  }

  let country = "";
  for (const [en, ko] of PREFIX) if (t.startsWith(en)) { country = ko; t = t.slice(en.length); }
  const tags: string[] = [];
  for (const [en, ko] of STAGE) if (t.startsWith(en)) { tags.push(ko); t = t.slice(en.length); }
  for (const [en, ko] of SUFFIX) if (t.endsWith(en)) { tags.push(ko); t = t.slice(0, -en.length); }

  const ko = TERMS[t];
  if (!ko) return title;
  return `${country}${ko}${tags.length ? ` (${tags.join("·")})` : ""}`;
}

/** 코인 시장에 크게 영향을 주는 미국 지표에 붙이는 한 줄 설명 */
export function tipKo(title: string, country: string): string | null {
  if (country !== "USD") return null;
  if (/(^|\s)(Core )?(CPI|PPI|PCE Price Index)( |$)/.test(title))
    return "물가 지표 · 예상보다 높으면 금리 인하 기대가 줄어 코인엔 보통 악재, 낮으면 호재";
  if (/Federal Funds Rate|FOMC (Statement|Press Conference|Economic Projections)/.test(title))
    return "연준 금리 결정 · 발표 직후 변동성이 가장 큰 이벤트";
  if (/FOMC Meeting Minutes/.test(title)) return "지난 FOMC 회의록 · 금리 경로 힌트";
  if (/Non-Farm Employment Change|Unemployment Rate|Unemployment Claims|Average Hourly Earnings|JOLTS/.test(title))
    return "고용 지표 · 고용이 강하면 금리 인하 기대↓(코인 악재), 약하면 반대";
  if (/GDP|Retail Sales|ISM .*PMI/.test(title)) return "경기 지표 · 예상치와의 차이만큼 방향이 정해짐";
  if (/Fed Chair .* Speaks/.test(title)) return "연준 의장 발언 · 금리 관련 언급에 주목";
  return null;
}
