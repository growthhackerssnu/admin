import { z } from "zod";

// 할 일 추가·고치기 본문. (route 파일은 HTTP 메서드 말고는 내보낼 수 없어서 여기 둔다.)
export const taskBody = z.object({
  title: z.string().trim().min(1, "제목을 입력하세요.").max(200),
  kind: z.enum(["schedule", "work", "meeting"]),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "날짜를 확인하세요.").nullable(),
  time: z.string().regex(/^\d{2}:\d{2}$/, "시각을 확인하세요.").nullable(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "끝 날짜를 확인하세요.").nullable(),
  assigneeIds: z.array(z.string()).max(30),
});
