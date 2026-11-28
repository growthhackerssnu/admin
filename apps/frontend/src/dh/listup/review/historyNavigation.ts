export type HistoryTab = "review" | "contact-history" | "collaboration-history";
export const historyTabs: { value: HistoryTab; label: string }[] = [
  { value: "review", label: "신규 기업 발굴" },
  { value: "contact-history", label: "기업 관리" },
  { value: "collaboration-history", label: "재수주" },
];
