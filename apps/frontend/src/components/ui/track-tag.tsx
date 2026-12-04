import type { ReactNode } from "react";
import { AppTag } from "@/components/ui/app-tag";

// 전형(DA·DS) 표시. 퀘스트와 지원자 검토가 같은 색을 쓴다 — DA 파랑, DS 초록, 그 밖(공통·모름) 회색.
export const TRACK_COLOR: Record<string, string> = { DA: "blue", DS: "green", 공통: "default" };

export function TrackTag({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <AppTag color={typeof children === "string" ? (TRACK_COLOR[children] ?? "default") : "default"} className={className}>
      {children}
    </AppTag>
  );
}
