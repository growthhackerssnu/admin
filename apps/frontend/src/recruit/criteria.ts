import type { RecruitCriterion } from "../hr/lib/api";

// 평가 항목은 저장은 한 줄 목록, 화면은 대분류 › 중분류 › 항목으로 묶어 보인다(처음 나온 순서대로).
export type CriterionTree = { category: string; groups: { group: string; items: RecruitCriterion[] }[] }[];

export function groupCriteria(list: RecruitCriterion[]): CriterionTree {
  const tree: CriterionTree = [];
  for (const c of list) {
    const category = c.category?.trim() ?? "";
    const group = c.group?.trim() ?? "";
    let cat = tree.find((t) => t.category === category);
    if (!cat) tree.push((cat = { category, groups: [] }));
    let grp = cat.groups.find((g) => g.group === group);
    if (!grp) cat.groups.push((grp = { group, items: [] }));
    grp.items.push(c);
  }
  return tree;
}

/** 묶은 순서대로 다시 편다(같은 대분류·중분류끼리 붙여 저장). */
export const flatten = (tree: CriterionTree) => tree.flatMap((c) => c.groups.flatMap((g) => g.items));

export const sumMax = (items: RecruitCriterion[]) => items.reduce((sum, c) => sum + c.max, 0);
/** 0.5점 같은 부분 점수도 깔끔하게 */
export const fmtPoint = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, ""));
/** "대분류 › 중분류" (없는 건 뺀다) */
export const pathOf = (c: RecruitCriterion) => [c.category, c.group].filter((x) => x?.trim()).join(" › ");
