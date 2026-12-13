// 기록에 남길 행동한 사람 이름. master 계정이 한 일은 어디에도 이름을 남기지 않는다(null).
export const actorName = (member: { master?: boolean | null; displayName: string }): string | null =>
  member.master ? null : member.displayName;
