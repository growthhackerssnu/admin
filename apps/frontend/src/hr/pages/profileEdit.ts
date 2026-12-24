import { EMAIL_ERROR, isEmailOrEmpty } from "@/lib/email";
import { PHOTO_FIELD } from "../lib/editRequestDisplay";
import { toStringArray, type EditRequest, type EditRequestFormValues, type PersonDetail } from "../lib/api";

// 프로필 제자리 편집(ProfileDetail)의 저장 규칙. 서버 계약(POST /edit-requests)은 그대로다:
// 매번 폼 전체 값을 보내고, 서버는 원본과 비교한 diff로 대기 중인 요청 하나를 만들거나 덮어쓴다
// (apps/backend/src/hr/lib/editRequests.ts, §12.3.1). 그래서 칸 하나를 고칠 때도
// "원본 + 내 대기 diff" 위에 그 칸만 바꿔 통째로 보낸다 — 앞서 고친 다른 칸의 대기 값이 유지된다.

// diff의 key는 서버가 쓰는 것과 반드시 같아야 한다(editRequests.ts computeDiff).
export const DIFF_KEY: Record<keyof EditRequestFormValues, { bucket: "structuredFields" | "freeTextSections"; key: string }> = {
  email: { bucket: "structuredFields", key: "이메일" },
  linkedin: { bucket: "structuredFields", key: "LinkedIn" },
  currentCareerOneLine: { bucket: "structuredFields", key: "현재 커리어" },
  cohort: { bucket: "structuredFields", key: "기수" },
  jobField: { bucket: "structuredFields", key: "직무 계열" },
  department: { bucket: "structuredFields", key: "학과" },
  studentId: { bucket: "structuredFields", key: "학번" },
  team: { bucket: "structuredFields", key: "소속팀" },
  careersText: { bucket: "freeTextSections", key: "careers" },
  activitiesText: { bucket: "freeTextSections", key: "activities" },
  projectsText: { bucket: "freeTextSections", key: "projects" },
};

export function isPendingField(pending: EditRequest | null, field: keyof EditRequestFormValues) {
  const { bucket, key } = DIFF_KEY[field];
  return Boolean(pending?.diff[bucket]?.[key]);
}

/** 승인을 기다리는 내 프로필 사진(diff key는 서버 profileImage.ts의 PHOTO_FIELD). 없으면 null. */
export function pendingPhoto(pending: EditRequest | null): string | null {
  return (pending?.diff.structuredFields[PHOTO_FIELD]?.after as string | undefined) ?? null;
}

// 원본 값 위에 "본인의 대기 중인 diff"가 있으면 그 after 값으로 덮어쓴다(직전 요청을 이어서 고치는 형태, §12.3).
export function buildInitialFormValues(person: PersonDetail, pending: EditRequest | null): EditRequestFormValues {
  const values: EditRequestFormValues = {
    email: person.email,
    linkedin: person.linkedin,
    currentCareerOneLine: person.currentCareerOneLine,
    cohort: person.cohort,
    jobField: person.jobField,
    department: person.department,
    studentId: person.studentId ?? null,
    team: person.team,
    careersText: person.careersText,
    activitiesText: person.activitiesText,
    projectsText: person.projectsText,
  };
  if (!pending) return values;
  for (const field of Object.keys(DIFF_KEY) as (keyof EditRequestFormValues)[]) {
    const { bucket, key } = DIFF_KEY[field];
    const entry = pending.diff[bucket]?.[key];
    if (!entry) continue;
    // 직무 계열이 단일 값이던 시절 제출된 대기 요청(문자열/null)도 배열로 맞춘다.
    (values as unknown as Record<string, unknown>)[field] = field === "jobField" ? toStringArray(entry.after) : entry.after;
  }
  return values;
}

// 예전 수정 폼의 제출 전 검사와 같다: 이메일 형식, 기수 필수.
export function validateProfileValues(values: EditRequestFormValues): string | null {
  if (!isEmailOrEmpty(values.email)) return EMAIL_ERROR;
  if (values.cohort === undefined || values.cohort === null) return "기수를 선택하세요.";
  return null;
}

/** 학번 입력 → 두 자리 숫자. "21", "21학번", "2021" 모두 21. 비우면 null, 숫자가 없으면 undefined(잘못된 값). */
export function parseStudentId(input: string): number | null | undefined {
  const text = input.trim();
  if (!text) return null;
  const digits = text.replace(/\D/g, "");
  if (digits.length === 2) return Number(digits);
  if (digits.length === 4) return Number(digits.slice(2));
  return undefined;
}

// 쉼표는 Notion 옵션 이름에 쓸 수 없어서 구분자로 처리한다.
export const splitTags = (next: string[]) => [
  ...new Set(next.flatMap((v) => v.split(",")).map((v) => v.trim()).filter(Boolean)),
];
