export type HistoryTab = "review" | "contact-history" | "collaboration-history";
export const historyTabs: { value: HistoryTab; label: string }[] = [
  { value: "review", label: "신규 기업 발굴" },
  // 재수주는 기업 관리의 "프로젝트 있음" 필터로 합쳤다. 예전 링크를 위해 보기 값은 남긴다.
  { value: "contact-history", label: "기업 관리" },
  { value: "collaboration-history", label: "기업 관리" },
];
