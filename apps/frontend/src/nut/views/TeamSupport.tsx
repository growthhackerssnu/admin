import { Input, InputNumber, Popconfirm, Select } from "antd";
import { useState } from "react";
import { AppButton as Button } from "@/components/ui/app-button";
import { accountingApi } from "../api";
import { Meter, ProjectMeta, money, projectName, shortDate, useNut } from "../shared";
import type { AccountingDetail, AccountingSummary, ProjectSuggestion } from "../types";

type Scope = "project" | "team";
type Term = "summer" | "regular";

// 팀 지원비 조각: 거래 내역에서 팀을 지정한 회계 행을 팀별로 모은다(그래서 거래 내역과 늘 같다).
// 따로 화면은 없다 — 프로젝트 화면(ContractsView)이 쓴다. 프로젝트 팀은 프로젝트 줄 편집기에서 적고,
// 여기 것은 운영팀(프로젝트와 상관없는 팀)과 프로젝트에 아직 안 이은 예전 팀 지원비를 보여준다.
// 팀 지원비 목록. addable이면 운영팀 칸 — '팀 추가'로 프로젝트 없는 팀을 만든다.
// 프로젝트 팀은 여기서 만들지 않는다(프로젝트 줄 편집기에서 적는다).
export function TeamColumn({
  title,
  intro,
  teams,
  projects,
  addable = false,
}: {
  title: string;
  intro?: string;
  teams: AccountingSummary[];
  // 이 반기 프로젝트 전부(연결 고르기용). 운영팀 칸은 빈 배열.
  projects: ProjectSuggestion[];
  addable?: boolean;
}) {
  const { data } = useNut();
  const [adding, setAdding] = useState(false);
  return (
    <section className="nut-term-column" aria-label={title}>
      <header className="nut-term-column__head">
        <h2>{title}</h2>
        {data.viewer.canEdit && addable && !adding && (
          <Button size="small" onClick={() => setAdding(true)}>
            팀 추가
          </Button>
        )}
      </header>
      {intro && <p className="nut-claims__intro">{intro}</p>}
      {adding && <TeamForm scope="team" term="" onDone={() => setAdding(false)} />}
      {teams.length === 0 && !adding ? (
        <p className="nut-empty">등록된 팀이 없습니다.</p>
      ) : (
        <div className="nut-team-list">
          {teams.map((team) => (
            <TeamSection
              key={team.id}
              team={team}
              projects={projects}
              entries={data.accountingDetails.filter(
                (detail) => detail.teamId === team.id,
              )}
            />
          ))}
        </div>
      )}
    </section>
  );
}

export function TeamSection({
  team,
  projects,
  entries,
}: {
  team: AccountingSummary;
  projects: ProjectSuggestion[];
  entries: AccountingDetail[];
}) {
  const { data, run } = useNut();
  const project = projects.find((row) => row.id === team.pastProjectId);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  // 운영팀은 지원비 하나뿐이다. 프로젝트 팀은 팀지원비·기술지원비.
  const categories =
    team.scope === "team"
      ? ([{ key: "support", label: "지원비" }] as const)
      : ([
          { key: "support", label: "팀지원비" },
          { key: "technical", label: "기술지원비" },
        ] as const);

  return (
    <section className="nut-panel nut-team">
      <header className="nut-team__head">
        <button
          type="button"
          className="nut-team__toggle"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <span aria-hidden>{open ? "▾" : "▸"}</span>
          <strong>{team.name}</strong>
          <span className="nut-team__count">내역 {team.entryCount}건</span>
        </button>
        {data.viewer.canEdit && (
          <Button
            type="text"
            size="small"
            onClick={() => setEditing((value) => !value)}
          >
            예산 수정
          </Button>
        )}
      </header>
      {project ? (
        <ProjectMeta project={project} />
      ) : team.pastProjectId ? (
        projects.length > 0 && <small className="nut-hint">이 반기 분기 밖 프로젝트에 이어져 있습니다.</small>
      ) : (
        team.scope === "project" &&
        (data.viewer.canEdit ? (
          <Select
            size="small"
            showSearch
            optionFilterProp="label"
            placeholder="프로젝트 연결 필요 — 프로젝트를 고르세요"
            aria-label={`${team.name} 프로젝트 연결`}
            options={projects
              .filter((row) => !row.teamId)
              .map((row) => ({ value: row.id, label: `${row.label} ${projectName(row)}` }))}
            onChange={(pastProjectId: string) =>
              run(
                () =>
                  accountingApi.saveTeam(data.period.id, {
                    id: team.id,
                    scope: team.scope,
                    term: team.term,
                    name: team.name,
                    supportBudget: team.supportBudget,
                    technicalBudget: team.technicalBudget,
                    note: team.note ?? null,
                    pastProjectId,
                  }),
                `${team.name}을 프로젝트에 이었습니다.`,
              )
            }
          />
        ) : (
          <small className="nut-hint">프로젝트 연결 필요</small>
        ))
      )}
      {editing && (
        <TeamForm
          scope={team.scope}
          term={team.term}
          team={team}
          onDone={() => setEditing(false)}
        />
      )}
      <div className="nut-team__meters">
        {categories.map(({ key, label }) => {
          const budget =
            key === "support" ? team.supportBudget : team.technicalBudget;
          const used =
            key === "support" ? team.supportSpent : team.technicalSpent;
          return (
            <div key={key} className="nut-team__meter">
              <div className="nut-budget-row__top">
                <span>{label}</span>
                <span
                  className={budget - used < 0 ? "nut-negative" : undefined}
                >
                  {budget - used < 0
                    ? `${money(used - budget)} 초과`
                    : `${money(budget - used)} 남음`}
                </span>
              </div>
              <Meter
                used={used}
                total={budget}
                label={`${team.name} ${label}`}
              />
              <span className="nut-budget-row__sub">
                {money(used)} / {money(budget)}
              </span>
            </div>
          );
        })}
      </div>
      {open &&
        (entries.length === 0 ? (
          <p className="nut-empty">아직 이 팀으로 지정된 거래가 없습니다.</p>
        ) : (
          <ul className="nut-list nut-team__body">
            {[...entries].reverse().map((entry) => (
              <li key={entry.id} className="nut-list__row">
                <div>
                  <strong>{entry.detail}</strong>
                  <span>
                    {shortDate(entry.date)}
                    {team.scope === "project"
                      ? ` · ${entry.category === "technical" ? "기술지원비" : "팀지원비"}`
                      : ""}
                    {entry.claimant ? ` · ${entry.claimant}` : ""}
                  </span>
                </div>
                <div className="nut-entry__end">
                  <span className="nut-amount">
                    −{entry.amount.toLocaleString("ko-KR")}원
                  </span>
                  <span className="nut-entry__balance">
                    남음 {money(entry.balance)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        ))}
    </section>
  );
}

// 팀 예산 폼. project를 주면 '이 프로젝트 팀 지원비 만들기' — 이름·학기는 프로젝트에서 온다.
export function TeamForm({
  scope,
  term,
  team,
  project,
  onDone,
}: {
  scope: Scope;
  term: Term | "";
  team?: AccountingSummary;
  project?: ProjectSuggestion;
  onDone: () => void;
}) {
  const { data, run } = useNut();
  const [value, setValue] = useState({
    name: team?.name ?? (project ? project.team.name : ""),
    supportBudget: team?.supportBudget ?? 0,
    technicalBudget: team?.technicalBudget ?? 0,
  });
  const amount = (key: "supportBudget" | "technicalBudget", label: string) => (
    <label>
      {label}
      <InputNumber
        min={0}
        addonAfter="원"
        value={value[key]}
        formatter={(input) =>
          input ? Number(input).toLocaleString("ko-KR") : ""
        }
        parser={(input) => Number((input ?? "").replace(/[^\d]/g, ""))}
        onChange={(input) => setValue({ ...value, [key]: input ?? 0 })}
      />
    </label>
  );
  return (
    <form
      className="nut-inline-form"
      onSubmit={async (event) => {
        event.preventDefault();
        const ok = await run(
          () =>
            accountingApi.saveTeam(data.period.id, {
              id: team?.id,
              scope,
              term: project ? project.team.term : term,
              name: value.name.trim(),
              ...(project && { pastProjectId: project.id }),
              supportBudget: value.supportBudget,
              technicalBudget: scope === "team" ? 0 : value.technicalBudget,
            }),
          project ? "팀 지원비를 저장했습니다." : team ? `${value.name} 예산을 고쳤습니다.` : `${value.name}을 추가했습니다.`,
        );
        if (ok) onDone();
      }}
    >
      {/* 프로젝트 팀 이름은 프로젝트 이름이라 따로 적지 않는다. */}
      {!project && !team?.pastProjectId && (
        <label>
          팀 이름
          <Input
            autoFocus
            value={value.name}
            onChange={(event) => setValue({ ...value, name: event.target.value })}
          />
        </label>
      )}
      {scope === "team"
        ? amount("supportBudget", "지원비 예산")
        : amount("supportBudget", "팀지원비 예산")}
      {scope === "project" && amount("technicalBudget", "기술지원비 예산")}
      <div className="nut-form-actions">
        {team && team.entryCount === 0 && (
          <Popconfirm
            title={`'${team.name}'을 지울까요?`}
            okText="지우기"
            cancelText="그대로 두기"
            okButtonProps={{ danger: true }}
            onConfirm={async () => {
              if (
                await run(
                  () => accountingApi.removeTeam(team.id),
                  `${team.name}을 지웠습니다.`,
                )
              )
                onDone();
            }}
          >
            <Button type="text" danger>
              팀 지우기
            </Button>
          </Popconfirm>
        )}
        <span className="nut-spacer" />
        <Button onClick={onDone}>취소</Button>
        <Button type="primary" htmlType="submit" disabled={!value.name.trim()}>
          {team || project ? "저장" : "추가"}
        </Button>
      </div>
    </form>
  );
}
