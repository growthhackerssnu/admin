import { useState } from "react";
import { ChevronDownIcon, ChevronRightIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { AppButton as Button } from "@/components/ui/app-button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { RecruitTrack } from "../hr/lib/api";
import { fmtPoint } from "./criteria";

// 평가 항목 편집: 대분류 › 중분류 › 항목(배점·전형·채점 규칙). 저장은 한 줄 목록(category·group 칸)이라
// 대분류·중분류 이름을 바꾸면 그 밑 항목들의 칸을 한꺼번에 바꾼다. 빈 중분류·대분류는 항목을 지우면 사라진다.

export type CriterionDraft = { id: string; name: string; max: string; track: RecruitTrack | null; category: string; group: string; rule: string };

const newId = () => Math.random().toString(36).slice(2, 10);
export const blankItem = (category: string, group: string): CriterionDraft => ({ id: newId(), name: "", max: "1", track: null, category, group, rule: "" });

type Tree = { category: string; groups: { group: string; items: CriterionDraft[] }[] }[];
function tree(list: CriterionDraft[]): Tree {
  const out: Tree = [];
  for (const c of list) {
    let cat = out.find((t) => t.category === c.category);
    if (!cat) out.push((cat = { category: c.category, groups: [] }));
    let grp = cat.groups.find((g) => g.group === c.group);
    if (!grp) cat.groups.push((grp = { group: c.group, items: [] }));
    grp.items.push(c);
  }
  return out;
}
const flat = (t: Tree) => t.flatMap((c) => c.groups.flatMap((g) => g.items));
const total = (items: CriterionDraft[], track?: RecruitTrack) =>
  items.filter((c) => !track || !c.track || c.track === track).reduce((s, c) => s + (Number(c.max) || 0), 0);

export function CriteriaEditor({
  label,
  value,
  onChange,
  disabled,
  ruleHint,
}: {
  label: string;
  value: CriterionDraft[];
  onChange: (next: CriterionDraft[]) => void;
  disabled?: boolean;
  /** 규칙 칸 안내(면접은 "~까지 말하면 몇 점") */
  ruleHint: string;
}) {
  const t = tree(value);
  const [openRules, setOpenRules] = useState<Set<string>>(() => new Set());
  const toggleRule = (id: string) => setOpenRules((s) => new Set(s.has(id) ? [...s].filter((x) => x !== id) : [...s, id]));
  const update = (id: string, patch: Partial<CriterionDraft>) => onChange(value.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const rename = (match: (c: CriterionDraft) => boolean, patch: Partial<CriterionDraft>) => onChange(value.map((c) => (match(c) ? { ...c, ...patch } : c)));
  // 새 항목은 그 중분류 맨 끝에 넣는다(묶음 순서를 지키려고 트리에서 넣고 다시 편다)
  const addItem = (category: string, group: string) => {
    const next = tree(value);
    const cat = next.find((c) => c.category === category);
    const grp = cat?.groups.find((g) => g.group === group);
    if (grp) grp.items.push(blankItem(category, group));
    else if (cat) cat.groups.push({ group, items: [blankItem(category, group)] });
    else next.push({ category, groups: [{ group, items: [blankItem(category, group)] }] });
    onChange(flat(next));
  };
  const nextName = (base: string, taken: string[]) => {
    for (let i = 1; ; i++) if (!taken.includes(`${base} ${i}`)) return `${base} ${i}`;
  };

  return (
    <fieldset className="crit" disabled={disabled}>
      <legend className="crit__legend">
        {label} 평가 항목
        <span className="recruit-sub">
          {" "}
          DA {fmtPoint(total(value, "DA"))}점 · DS {fmtPoint(total(value, "DS"))}점
        </span>
      </legend>
      {t.map((cat) => {
        const catItems = cat.groups.flatMap((g) => g.items);
        return (
          <section key={cat.category || "_"} className="crit__cat">
            <header className="crit__cat-head">
              <Input
                className="crit__cat-name"
                placeholder="대분류 (예: Part 3 대기실 퀘스트)"
                value={cat.category}
                onChange={(e) => rename((c) => c.category === cat.category, { category: e.target.value })}
              />
              <span className="recruit-sub">{fmtPoint(total(catItems))}점</span>
            </header>
            {cat.groups.map((grp) => (
              <div key={grp.group || "_"} className="crit__grp">
                <div className="crit__grp-head">
                  <Input
                    className="crit__grp-name"
                    placeholder="중분류 (예: 문제 1 헤드라이너 조합)"
                    value={grp.group}
                    onChange={(e) => rename((c) => c.category === cat.category && c.group === grp.group, { group: e.target.value })}
                  />
                  <span className="recruit-sub">{fmtPoint(total(grp.items))}점</span>
                </div>
                {grp.items.map((c) => (
                  <div key={c.id} className="crit__item">
                    <div className="crit__row">
                      <Select value={c.track ?? "common"} onValueChange={(v) => update(c.id, { track: v === "common" ? null : (v as RecruitTrack) })} disabled={disabled}>
                        <SelectTrigger aria-label="전형" className="crit__track">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="common">공통</SelectItem>
                          <SelectItem value="DA">DA</SelectItem>
                          <SelectItem value="DS">DS</SelectItem>
                        </SelectContent>
                      </Select>
                      <Input placeholder="항목 (예: 시간대별 트래픽 기반 설명)" value={c.name} onChange={(e) => update(c.id, { name: e.target.value })} />
                      <Input
                        className="crit__max"
                        type="text"
                        inputMode="decimal"
                        aria-label="배점"
                        value={c.max}
                        onChange={(e) => update(c.id, { max: e.target.value.replace(/[^0-9.]/g, "") })}
                      />
                      <span className="recruit-sub">점</span>
                      <Button type="text" aria-label="채점 규칙" onClick={() => toggleRule(c.id)} className={c.rule ? "crit__rule-btn has-rule" : "crit__rule-btn"}>
                        {openRules.has(c.id) ? <ChevronDownIcon className="size-4" aria-hidden /> : <ChevronRightIcon className="size-4" aria-hidden />}
                        규칙
                      </Button>
                      {!disabled && (
                        <Button type="text" aria-label="항목 지우기" onClick={() => onChange(value.filter((x) => x.id !== c.id))}>
                          <Trash2Icon className="size-4" aria-hidden />
                        </Button>
                      )}
                    </div>
                    {openRules.has(c.id) && (
                      <Textarea className="crit__rule" placeholder={ruleHint} value={c.rule} onChange={(e) => update(c.id, { rule: e.target.value })} />
                    )}
                  </div>
                ))}
                {!disabled && (
                  <Button type="text" className="crit__add" onClick={() => addItem(cat.category, grp.group)}>
                    <PlusIcon className="size-4" aria-hidden /> 항목
                  </Button>
                )}
              </div>
            ))}
            {!disabled && (
              <Button
                type="text"
                className="crit__add"
                onClick={() => addItem(cat.category, nextName("중분류", cat.groups.map((g) => g.group)))}
              >
                <PlusIcon className="size-4" aria-hidden /> 중분류
              </Button>
            )}
          </section>
        );
      })}
      {!disabled && (
        <Button type="text" className="crit__add" onClick={() => addItem(nextName("대분류", t.map((c) => c.category)), "")}>
          <PlusIcon className="size-4" aria-hidden /> 대분류
        </Button>
      )}
    </fieldset>
  );
}
