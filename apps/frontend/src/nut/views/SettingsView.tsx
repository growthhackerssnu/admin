import { ConfirmDialog } from "@/components/ui/confirmation-dialog";
import { LiveNumber } from "@/components/ui/live-number";
import { Plus, Trash2 } from "lucide-react";
import { Fragment, useState } from "react";
import { AppButton as Button } from "@/components/ui/app-button";
import { Input } from "@/components/ui/input";
import { budgetApi } from "../api";
import { NumberInput, PlainSelect, money, useNut } from "../shared";
import { ContractRules } from "./ContractsView";
import type { BudgetNode, BudgetParameter, FinanceOverview } from "../types";

// 설정: 예전 시트 '예산안'처럼 인원·단가를 바꾸면 그 값을 쓰는 예산이 바로 다시 계산된다.
// 보기는 모두, 고치기는 총무·admin만.
// 무엇을 위한 돈인지 순서대로. 인원은 위의 표로 따로 보여준다.
const CATEGORIES = [
  "인원",
  "방학 프로젝트",
  "정규 프로젝트",
  "운영팀 지원",
  "행사·복지",
  "구독·환율",
  "기타",
];
const TEAMS = [
  { key: "business", label: "대협" },
  { key: "hr", label: "HR" },
  { key: "pr", label: "PR" },
];
// NUT 인원(회장·부회장·총무 3명)은 바뀌지 않는 값이라 설정 화면에 두지 않는다(값은 서버에 그대로, NUT 지원비 식이 쓴다).
const FIXED = new Set(["nut-senior", "nut-junior"]);
// 운영 기수·신입 기수. 열 제목은 반기의 운영팀 기수로 채운다(2026-2 → 19기·20기).
const COHORTS = ["senior", "junior"] as const;

// '방학 프로젝트'·'정규 프로젝트' 묶음은 반기의 분기로 부른다: 2026-2h → 26-3Q·26-4Q, 2027-1h → 27-1Q·27-2Q.
function categoryTitle(category: string, periodId: string) {
  const yy = periodId.slice(2, 4);
  const first = periodId.endsWith("1h");
  if (category === "방학 프로젝트") return `${yy}-${first ? 1 : 3}Q 프로젝트`;
  if (category === "정규 프로젝트") return `${yy}-${first ? 2 : 4}Q 프로젝트`;
  return category;
}

function identifiers(expression: string | undefined) {
  return new Set(expression?.match(/[a-z][a-z0-9-]*/g) ?? []);
}

// 이 기준을 (직접 또는 총원·참여 인원 같은 계산 기준을 거쳐) 쓰는 예산 항목.
function usedBy(data: FinanceOverview, id: string) {
  const ids = new Set([id]);
  data.derivedParameters.forEach((derived) => {
    if ([...identifiers(derived.expression)].some((name) => ids.has(name)))
      ids.add(derived.id);
  });
  return data.budgetTree.filter((node) =>
    [...identifiers(node.formulaExpression)].some((name) => ids.has(name)),
  );
}

function format(value: number, unit: string) {
  const text = Number.isInteger(value)
    ? value.toLocaleString("ko-KR")
    : String(value);
  return unit === "$" ? `$${text}` : `${text}${unit}`;
}

// 저장 후 안내: 어떤 예산이 얼마나 바뀌었는지.
function changeSummary(
  before: BudgetNode[],
  after: FinanceOverview,
  label: string,
  value: number,
  unit: string,
) {
  const old = new Map(before.map((node) => [node.id, node.budget]));
  const changed = after.budgetTree.filter(
    (node) =>
      node.level === "minor" &&
      old.has(node.id) &&
      old.get(node.id) !== node.budget,
  );
  const head = `${label}을 ${format(value, unit)}로 바꿨어요.`;
  if (!changed.length) return `${head} 바뀐 예산은 없어요.`;
  const parts = changed.slice(0, 3).map((node) => {
    const diff = node.budget - old.get(node.id)!;
    return `${node.name} ${diff > 0 ? "+" : "−"}${money(Math.abs(diff))}`;
  });
  return `${head} ${parts.join(", ")}${changed.length > 3 ? ` 외 ${changed.length - 3}개` : ""}`;
}

export default function SettingsView() {
  const { data } = useNut();
  const canEdit = data.viewer.canEdit;
  const [adding, setAdding] = useState(false);
  const byId = new Map(
    data.parameters.map((parameter) => [parameter.id, parameter]),
  );
  const derived = new Map(
    data.derivedParameters.map((item) => [item.id, item]),
  );
  const grid = TEAMS.every((team) =>
    COHORTS.every((cohort) => byId.has(`${team.key}-${cohort}`)),
  );
  const gridIds = new Set(
    grid
      ? TEAMS.flatMap((team) =>
          COHORTS.map((cohort) => `${team.key}-${cohort}`),
        )
      : [],
  );
  const groups = CATEGORIES.map((category) => ({
    category,
    items: data.parameters
      .filter(
        (parameter) =>
          (CATEGORIES.includes(parameter.category)
            ? parameter.category
            : "기타") === category,
      )
      .filter((parameter) => !gridIds.has(parameter.id) && !FIXED.has(parameter.id)),
  }));

  return (
    <div className="nut-settings">
      {!canEdit && <p className="nut-claims__intro">수정은 총무와 관리자만 할 수 있어요.</p>}

      {grid && (
        <section className="nut-panel" aria-labelledby="headcount">
          <header className="nut-panel__head">
            <div>
              <h2 id="headcount">운영팀 인원</h2>
            </div>
          </header>
          <table className="nut-headcount">
            <thead>
              <tr>
                <th scope="col">팀</th>
                {COHORTS.map((cohort) => (
                  <th scope="col" key={cohort}>
                    {cohort === "senior"
                      ? data.period.operatingCohort
                      : data.period.operatingCohort + 1}
                    기
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {TEAMS.map((team) => (
                <tr key={team.key}>
                  <th scope="row">{team.label}</th>
                  {COHORTS.map((cohort) => (
                    <td key={cohort}>
                      <ParameterInput
                        parameter={byId.get(`${team.key}-${cohort}`)!}
                        canEdit={canEdit}
                        compact
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">총원</th>
                {COHORTS.map((cohort) => (
                  <td key={cohort}>
                    {derived.get(`cohort-${cohort}`)?.value ?? "−"}명
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </section>
      )}

      {groups
        .filter((group) => group.items.length > 0)
        .map((group) => (
          <section
            key={group.category}
            className="nut-panel"
            aria-label={group.category}
          >
            <header className="nut-panel__head">
              <h2>{categoryTitle(group.category, data.period.id)}</h2>
            </header>
            {data.derivedParameters.some(
              (item) =>
                item.category === group.category &&
                !item.id.startsWith("cohort-"),
            ) && (
              <ul className="nut-derived">
                {data.derivedParameters
                  .filter(
                    (item) =>
                      item.category === group.category &&
                      !item.id.startsWith("cohort-"),
                  )
                  .map((item) => (
                    <li key={item.id}>
                      <span>{item.label}</span>
                      <strong>{format(item.value, item.unit)}</strong>
                    </li>
                  ))}
              </ul>
            )}
            <ul className="nut-setting-list">
              {group.items.map((parameter) => (
                <SettingRow
                  key={parameter.id}
                  parameter={parameter}
                  canEdit={canEdit}
                />
              ))}
            </ul>
          </section>
        ))}

      <ContractRules />

      {canEdit &&
        (adding ? (
          <NewSetting onDone={() => setAdding(false)} />
        ) : (
          <div>
            <Button icon={<Plus size={14} aria-hidden />} onClick={() => setAdding(true)}>기준</Button>
          </div>
        ))}
    </div>
  );
}

function SettingRow({
  parameter,
  canEdit,
}: {
  parameter: BudgetParameter;
  canEdit: boolean;
}) {
  const { data, run } = useNut();
  const uses = usedBy(data, parameter.id);
  return (
    <li className="nut-setting">
      <div className="nut-setting__label">
        <strong>{parameter.label}</strong>
        {parameter.description && <span>{parameter.description}</span>}
        {uses.length > 0 ? (
          <span className="nut-setting__uses">
            쓰는 곳:{" "}
            {uses.map((node, i) => (
              <Fragment key={node.id}>
                {i ? " · " : ""}
                {node.name} (항목 합계 <LiveNumber>{money(node.budget)}</LiveNumber>)
              </Fragment>
            ))}
          </span>
        ) : (
          <span className="nut-setting__uses">
            아직 이 값을 쓰는 예산이 없어요.
          </span>
        )}
      </div>
      <div className="nut-setting__value">
        <ParameterInput parameter={parameter} canEdit={canEdit} />
        {canEdit && uses.length === 0 && (
          <ConfirmDialog danger okText="삭제" cancelText="그대로 두기"
            title={`'${parameter.label}' 기준을 삭제할까요?`}
            onConfirm={() =>
              void run(
                () => budgetApi.removeParameter(data.period.id, parameter.id),
                "기준을 삭제했어요.",
              )
            }
          >
            <Button type="text" size="small" icon={<Trash2 size={14} aria-hidden />} aria-label="삭제" title="삭제" />
          </ConfirmDialog>
        )}
      </div>
    </li>
  );
}

// 값을 바꾸고 칸을 벗어나거나 Enter를 누르면 저장한다.
function ParameterInput({
  parameter,
  canEdit,
  compact,
}: {
  parameter: BudgetParameter;
  canEdit: boolean;
  compact?: boolean;
}) {
  const { data, run } = useNut();
  const [value, setValue] = useState<number | null>(parameter.value);
  const decimals =
    !Number.isInteger(parameter.value) ||
    parameter.unit === "$" ||
    parameter.unit === "개월";
  if (!canEdit)
    return (
      <span className="nut-setting__readonly">
        {format(parameter.value, parameter.unit)}
      </span>
    );

  const save = () => {
    if (value === null || value === parameter.value) return;
    const before = data.budgetTree;
    void run(
      () => budgetApi.updateParameter(data.period.id, parameter.id, value),
      (next) =>
        changeSummary(before, next, parameter.label, value, parameter.unit),
    );
  };
  return (
    <NumberInput
      className={
        compact
          ? "nut-setting__input nut-setting__input--compact"
          : "nut-setting__input"
      }
      aria-label={parameter.label}
      step={decimals ? 0.01 : parameter.unit === "원" ? 1000 : 1}
      integer={!decimals}
      min={0}
      value={value}
      suffix={parameter.unit === "$" ? undefined : parameter.unit}
      prefix={parameter.unit === "$" ? "$" : undefined}
      onChange={setValue}
      onBlur={save}
      onKeyDown={(event) => event.key === "Enter" && save()}
    />
  );
}

function NewSetting({ onDone }: { onDone: () => void }) {
  const { data, run } = useNut();
  const [draft, setDraft] = useState({
    label: "",
    id: "",
    value: 0,
    unit: "원",
    category: "행사·복지",
    description: "",
  });
  const validId = /^[a-z][a-z0-9-]{1,63}$/.test(draft.id);
  return (
    <form
      className="nut-inline-form"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!draft.label.trim() || !validId) return;
        if (
          await run(
            () => budgetApi.createParameter(data.period.id, draft),
            `${draft.label} 기준을 추가했어요.`,
          )
        )
          onDone();
      }}
    >
      <label>
        이름
        <Input
          autoFocus
          placeholder="예: 홈커밍 1인당 지원"
          value={draft.label}
          onChange={(event) =>
            setDraft({ ...draft, label: event.target.value })
          }
        />
      </label>
      <label>
        계산식에 쓸 영문 이름
        <Input
          placeholder="예: homecoming-per-person"
          value={draft.id}
          aria-invalid={draft.id && !validId ? true : undefined}
          onChange={(event) =>
            setDraft({ ...draft, id: event.target.value.trim() })
          }
        />
        <small>예산 항목의 계산식에서 이 이름으로 써요.</small>
      </label>
      <label>
        묶음
        <PlainSelect
          value={draft.category}
          options={CATEGORIES.map((category) => ({
            value: category,
            label: categoryTitle(category, data.period.id),
          }))}
          onChange={(category) => setDraft({ ...draft, category })}
        />
      </label>
      <label>
        값
        <Input
          type="number"
          min={0}
          value={draft.value}
          onChange={(event) =>
            setDraft({ ...draft, value: event.target.value === "" ? 0 : Number(event.target.value) })
          }
        />
      </label>
      <label>
        단위
        <Input
          value={draft.unit}
          onChange={(event) => setDraft({ ...draft, unit: event.target.value })}
        />
      </label>
      <div className="nut-form-actions">
        <Button onClick={onDone}>취소</Button>
        <Button
          type="primary"
          htmlType="submit"
          disabled={!draft.label.trim() || !validId}
        >
          추가
        </Button>
      </div>
    </form>
  );
}
