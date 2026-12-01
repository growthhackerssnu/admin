// 이메일 형식 검사 — 이메일을 받는 칸은 모두 이것으로 본다(백엔드는 zod .email()로 다시 본다).
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const isEmail = (value: string) => EMAIL_PATTERN.test(value.trim());
/** 비워도 되는 칸: 비었거나 이메일이면 true. */
export const isEmailOrEmpty = (value: string | null | undefined) => !value?.trim() || isEmail(value);
export const EMAIL_ERROR = "이메일 형식이 아닙니다(예: name@example.com).";
