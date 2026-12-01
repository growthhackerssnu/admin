export type HistoryTab = "review" | "contact-history" | "collaboration-history";
export const historyTabs: { value: HistoryTab; label: string }[] = [
  { value: "review", label: "신규 기업 발굴" },
  // 기업 관리는 수주 관리의 "기업" 탭으로, 재수주는 그 안의 "프로젝트 있음" 필터로 합쳤다.
  // 보기 값은 목록 범위를 가르는 데 그대로 쓴다(주소는 view=sales-pipeline&lens=companies, 프로젝트 있음은 &projects=with).
  { value: "contact-history", label: "수주 관리" },
  { value: "collaboration-history", label: "수주 관리" },
];
