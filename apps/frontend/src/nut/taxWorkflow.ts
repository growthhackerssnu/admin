// 세금 탭의 신고 절차. 단계 체크는 기간별 키(<prefix><id>)로 nut.tax_inputs에 저장된다:
// 법인세 fy:<FY>:corp:step: / 부가세 vat:<YYYY-기>:step: / 원천세 wh:<YYYY-MM>:step:.
// 근거는 2026년 법령 기준 요약이다. 실제 신고 전에는 세무사와 확인한다.

// links: 그 단계를 하는 곳. 홈택스·위택스는 메뉴 주소가 개편 때마다 바뀌어서 첫 화면만 링크하고
// 메뉴 경로(path)를 글로 적는다.
export type TaxLink = { label: string; url: string; path?: string };
export type TaxStep = { id: string; title: string; detail: string; links?: TaxLink[] };

// 메뉴 경로는 2025~2026 개편된 홈택스 기준(국세청 2026년 1기 확정 부가가치세 신고안내 매뉴얼 등).
// '(확인 필요)'는 공식 안내에서 끝까지 확인하지 못한 경로다.
const HOMETAX = "https://www.hometax.go.kr";
const WETAX = "https://www.wetax.go.kr";
const hometax = (path: string): TaxLink => ({ label: "홈택스", url: HOMETAX, path });
const wetax = (path: string): TaxLink => ({ label: "위택스", url: WETAX, path });
const PAY = hometax("납부·고지·환급 › 세금납부 › 납부할 세액 조회/납부 (기한 지나면 국세납부 › 자진납부)");

// 부가세: 법인 일반과세자. 과세기간 1기(1~6월)·2기(7~12월), 기마다 예정·확정(부가가치세법 제5·48·49조).
export const VAT_STEPS: TaxStep[] = [
  {
    id: "prelim",
    title: "예정신고 또는 예정고지 납부",
    detail:
      "법인은 예정신고기간(1~3월·7~9월)분을 4/25·10/25까지 신고합니다. 직전 과세기간 공급가액이 1.5억 미만이면 대신 예정고지(직전 납부세액의 50%, 50만원 미만이면 고지 없음) 고지서만 냅니다(부가가치세법 제48조).",
    links: [
      hometax("세금신고 › 부가가치세 신고 › 부가가치세 과세신고(일반·간이·대리납부) › 신고서 작성하기 (예정 선택)"),
      hometax("고지 금액: 세금신고 › 신고도움 자료 조회 › 예정고지(부과) 세액조회"),
      PAY,
    ],
  },
  {
    id: "sales",
    title: "매출 세금계산서 발급 확인",
    detail:
      "과세 수익(프로젝트 대금 등)마다 공급시기에 전자세금계산서를 발급합니다. 법인은 전자 발급 의무이고, 월합계는 다음 달 10일까지, 발급 다음 날까지 국세청에 전송됩니다(부가가치세법 제32·34조).",
    links: [
      hometax("계산서·영수증·카드 › 전자(세금)계산서 발급 › 건별 발급 (확인 필요)"),
      hometax("발급 확인: 계산서·영수증·카드 › 전자(세금)계산서 조회 › 조회 › 발급목록조회 (매출)"),
    ],
  },
  {
    id: "purchases",
    title: "매입 증빙 모으기",
    detail:
      "세금계산서·법인카드 전표만 공제됩니다(제38조, 신용카드매출전표 제46조). 홈택스에서 전자세금계산서 목록과 사업용 신용카드 매입 내역을 내려받아 아래 목록과 맞추세요. 접대비, 비영업용 승용차, 사업과 무관한 지출, 고유목적사업(면세) 관련 지출은 공제되지 않습니다(제39조).",
    links: [
      hometax("계산서·영수증·카드 › 전자(세금)계산서 조회 › 조회 › 발급목록조회 (매입)"),
      hometax("계산서·영수증·카드 › 신용카드 매입 › 매입내역(공제금액) 조회 — 법인 명의 카드는 등록 없이 조회됨"),
    ],
  },
  {
    id: "compute",
    title: "세액 계산·검토",
    detail: "매출세액 − 매입세액. 아래 계산과 홈택스 자료가 맞는지 확인합니다.",
  },
  {
    id: "file",
    title: "홈택스 확정신고",
    detail:
      "세금계산서합계표, 신용카드매출전표등 수령명세서를 함께 냅니다. 기한 안에 전송된 전자세금계산서는 합계만 적습니다. 과세기간이 끝나고 25일(7/25·1/25) 안에(제49조).",
    links: [
      hometax("세금신고 › 부가가치세 신고 › 부가가치세 과세신고(일반·간이·대리납부) › 신고서 작성하기 (확정 선택)"),
      hometax("예정신고 미환급세액: 나의홈택스 › 나의세금신고 › 세금신고내역"),
    ],
  },
  {
    id: "pay",
    title: "부가세 납부",
    detail: "신고 기한까지 냅니다. 예정고지·예정신고로 낸 세액은 확정신고 때 빼고 냅니다.",
    links: [PAY],
  },
  {
    id: "archive",
    title: "증빙 보관",
    detail: "세금계산서·카드 전표·신고서를 5년 보관합니다.",
  },
];

// 원천세: 외부 강사·프리랜서에게 준 돈. 지급할 때 떼고 지급한 달 기준으로 신고·납부한다.
export const WITHHOLDING_STEPS: TaxStep[] = [
  {
    id: "payee",
    title: "지급 대상·소득 구분 확인",
    detail:
      "받는 사람 이름·주민등록번호·주소를 받고, 계속·반복 용역이면 사업소득(3.3%), 일시적 강연·심사·자문이면 기타소득(8.8%, 필요경비 60%)으로 나눕니다(소득세법 제129조, 제37조②).",
  },
  {
    id: "withhold",
    title: "떼고 지급",
    detail:
      "지급액에서 원천세를 빼고 보냅니다. 기타소득은 건당 지급액 12.5만원 이하(소득금액 5만원 이하)면 과세최저한이라 떼지 않습니다(소득세법 제84조) — 그 금액은 아래 지급액에서 빼세요.",
  },
  {
    id: "file",
    title: "원천징수이행상황신고 (홈택스)",
    detail:
      "지급한 달의 다음 달 10일까지, 반기별 납부 승인을 받았다면 7월 10일·1월 10일까지(소득세법 제128조). 사업소득은 코드 A25, 인적용역 기타소득은 A59에 적습니다.",
    links: [hometax("세금신고 › 원천세 신고 › 일반신고(정기신고) (확인 필요)")],
  },
  {
    id: "pay",
    title: "원천세 납부",
    detail: "신고와 같은 기한까지 국세(3% 또는 8%)를 냅니다.",
    links: [PAY],
  },
  {
    id: "local",
    title: "지방소득세 특별징수 납부 (위택스)",
    detail: "국세의 10%(0.3%·0.8%)를 같은 기한까지 위택스에 따로 신고·납부합니다(지방세법 제103조의13).",
    links: [wetax("신고하기 › 지방소득세 › 특별징수")],
  },
  {
    id: "simple",
    title: "간이지급명세서 제출",
    detail:
      "사업소득·인적용역 기타소득은 지급한 달의 다음 달 말일까지 냅니다(소득세법 제164조의3). 받는 사람마다 성명·주민등록번호·업종코드를 적습니다. 기타소득의 매월 제출 시행·가산세 유예 여부는 세무사와 확인하세요.",
    links: [hometax("지급명세·자료·공익법인 › 일용·간이지급명세서 제출 › 직접작성 또는 엑셀 제출")],
  },
];

// 오늘 기준 남은 날. 지난 기한은 null.
export function daysLeft(date: string, today: string) {
  const diff = (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000;
  return diff < 0 ? null : diff;
}

export function dDayLabel(date: string, today: string) {
  const left = daysLeft(date, today);
  return left === null ? "지남" : left === 0 ? "D-day" : `D-${left}`;
}

// 엑셀에서 바로 열리는 CSV. 쉼표·따옴표·줄바꿈이 든 칸은 따옴표로 감싼다.
export function toCsv(rows: Array<Array<string | number>>) {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const text = String(cell);
          return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
        })
        .join(","),
    )
    .join("\n");
}
