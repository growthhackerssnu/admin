import { useMemo, useRef, useState } from "react";
import { LiveNumber } from "@/components/ui/live-number";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { TableCell, TableRow } from "@/components/ui/table";
import { useConfirmation } from "@/components/ui/confirmation-dialog";
import { WorkspaceError } from "@/components/ui/workspace-error";
import { WorkspaceTable } from "@/components/ui/workspace-table";
import type {
  AssignmentInput,
  AssignmentMember,
  AssignmentPreview,
  OperationsSummary,
} from "./liveRepository";
import type { SettingsRepository } from "./settingsRepository";
import { PipelineValves } from "./PipelineValves";
import { PersonName } from "@/components/ui/person-avatar";
import { CompanyName } from "@/components/ui/company-logo";
import type { QueueItemKind } from "./liveRepository";
import { QueueItemsDialog } from "./QueueItemsDialog";

const dateText = (offsetDays: number) => {
  const day = new Date();
  day.setDate(day.getDate() + offsetDays);
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
};

/** 대협봇 파이프라인(수집·자동 제외·조사), 검토 큐 지표, 배정 줄과 팀원별 배정 표(여기서 바로 배정). 권한 확인은 설정 페이지가 먼저 한다. */
export function QueueAssignmentSettings({
  repository,
  summary,
  members,
  reload,
}: {
  repository: SettingsRepository;
  summary: OperationsSummary;
  members: AssignmentMember[];
  reload: () => Promise<void>;
}) {
  const [input, setInput] = useState<AssignmentInput>({
    workStartsOn: dateText(0),
    workEndsOn: dateText(7),
    memberIds: [],
    perMemberCount: 1,
  });
  const [preview, setPreview] = useState<AssignmentPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const confirmKey = useRef<string | null>(null);
  const { confirm, dialog } = useConfirmation();
  const changeInput = (next: AssignmentInput) => {
    setInput(next);
    setPreview(null);
    confirmKey.current = null;
    setNotice("");
    setError("");
  };
  const act = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : "요청에 실패했어요.",
      );
    } finally {
      setBusy(false);
    }
  };
  const names = new Map(members.map((member) => [member.id, member.name]));
  const requestedCount = input.memberIds.length * input.perMemberCount;
  const insufficientQueue = requestedCount > summary.assignable;
  // 흐름 순서: 조사 대기 → 배정 가능 → 이번 분기 발송.
  const metrics: { kind: QueueItemKind; label: string; value: number }[] = [
    { kind: "researching", label: "조사 대기", value: summary.researching },
    { kind: "assignable", label: "배정 가능", value: summary.assignable },
    { kind: "sent", label: "이번 분기 발송", value: summary.sentThisRound },
  ];
  // 숫자를 누르면 그 목록을 모달로 연다(실서버 저장소만 — 샘플 저장소엔 목록이 없다).
  const [openKind, setOpenKind] = useState<QueueItemKind | null>(null);
  // 저장소는 클래스라 메서드를 떼어 넘기면 this가 끊긴다. 모달이 매 렌더 다시 불러오지 않게 저장소마다 한 번만 만든다.
  const loaders = useMemo(() => repository.loadQueueItems && repository.loadCandidate
    ? { items: repository.loadQueueItems.bind(repository), candidate: repository.loadCandidate.bind(repository) }
    : null, [repository]);
  const canOpen = loaders !== null;
  const photoOf = new Map(members.map((member) => [member.id, member.photo]));
  // 배정 표: 서버가 기수·이름 순으로 준다. 배정 가능한 팀원 목록만 따로 올 때(예전 서버)는 그 사람들을 덧붙인다.
  const listed = summary.members ?? [];
  const rows = [
    ...listed,
    ...members
      .filter((member) => !listed.some((row) => row.memberId === member.id))
      .map((member) => ({ memberId: member.id, name: member.name, photo: member.photo ?? null, cohort: null, assignable: true, unreviewed: 0, reviewing: 0, approved: 0, rejected: 0, sentThisRound: 0, total: 0 })),
  ];
  const assignableIds = new Set(members.map((member) => member.id));
  const pickable = rows.filter((row) => row.assignable !== false && assignableIds.has(row.memberId)).map((row) => row.memberId);
  const canAssign = pickable.length > 0;

  return (
    <div className="uw-settings-panel">
      {dialog}
      {error && <WorkspaceError message={error} />}
      {notice && (
        <p className="uw-ops-notice" role="status">
          {notice}
        </p>
      )}
      <PipelineValves repository={repository} summary={summary} reload={reload} onError={setError} />
      <section className="uw-ops-section" aria-labelledby="uw-ops-queue-title">
        <div className="uw-ops-section-head">
          <div>
            <h2 id="uw-ops-queue-title">현재 검토 큐</h2>
          </div>
        </div>
        <dl className="uw-ops-metrics">
          {metrics.map((metric) => (
            <div key={metric.label}>
              <dt>{metric.label}</dt>
              <dd>
                {canOpen && metric.value > 0 ? (
                  <button type="button" className="uw-ops-metric-open" aria-label={`${metric.label} 목록 보기`} onClick={() => setOpenKind(metric.kind)}>
                    <LiveNumber value={metric.value} />
                  </button>
                ) : <LiveNumber value={metric.value} />}
              </dd>
            </div>
          ))}
        </dl>
        {loaders && (
          <QueueItemsDialog
            kind={openKind}
            total={metrics.find((metric) => metric.kind === openKind)?.value ?? 0}
            onClose={() => setOpenKind(null)}
            loadItems={loaders.items}
            loadCandidate={loaders.candidate}
          />
        )}
        {canAssign && (
          <div className="uw-ops-assign">
            <Field orientation="horizontal">
              <FieldLabel htmlFor="ops-count">팀원당 기업 수</FieldLabel>
              <Input
                id="ops-count"
                type="number"
                min={1}
                max={100}
                value={input.perMemberCount}
                disabled={busy}
                onChange={(event) => changeInput({ ...input, perMemberCount: Number(event.target.value) })}
              />
            </Field>
            <span>
              {!input.memberIds.length
                ? "표에서 배정할 팀원을 고르세요"
                : insufficientQueue
                  ? <>배정 가능 <LiveNumber value={summary.assignable} unit="건" /> · 요청 {requestedCount}건</>
                  : `${input.memberIds.length}명 · 총 ${requestedCount}건`}
            </span>
            <Button
              variant={preview ? "outline" : "default"}
              disabled={busy || !input.memberIds.length || input.perMemberCount < 1 || insufficientQueue}
              onClick={() =>
                void act(async () => {
                  const result = await repository.previewAssignment(input);
                  setPreview(result);
                  confirmKey.current = crypto.randomUUID();
                })
              }
            >
              {busy && <Spinner />} 배정 미리보기
            </Button>
          </div>
        )}
        {rows.length > 0 && (
          <div className="uw-ops-member-stats-wrap">
          <WorkspaceTable
            className="uw-ops-member-stats"
            caption="팀원별 배정"
            columns={[
              {
                key: "pick",
                label: (
                  <input
                    type="checkbox"
                    aria-label="배정할 팀원 전체 선택"
                    checked={pickable.length > 0 && input.memberIds.length === pickable.length}
                    ref={(el) => {
                      if (el) el.indeterminate = input.memberIds.length > 0 && input.memberIds.length < pickable.length;
                    }}
                    disabled={busy || !pickable.length}
                    onChange={(event) => changeInput({ ...input, memberIds: event.target.checked ? pickable : [] })}
                  />
                ),
              },
              { key: "name", label: "팀원" },
              { key: "cohort", label: "기수" },
              { key: "total", label: <span className="uw-num">배정</span> },
              { key: "unreviewed", label: <span className="uw-num">검토 전</span> },
              { key: "reviewing", label: <span className="uw-num">검토 중</span> },
              { key: "approved", label: <span className="uw-num">승인</span> },
              { key: "rejected", label: <span className="uw-num">제외</span> },
              { key: "sent", label: <span className="uw-num">이번 분기 발송</span> },
            ]}
          >
            {rows.map((row) => (
              <TableRow key={row.memberId}>
                <TableCell className="uw-ops-pick">
                  {row.assignable !== false && (
                    <input
                      type="checkbox"
                      aria-label={`${row.name}에게 배정`}
                      checked={input.memberIds.includes(row.memberId)}
                      disabled={busy}
                      onChange={(event) =>
                        changeInput({
                          ...input,
                          memberIds: event.target.checked
                            ? [...input.memberIds, row.memberId]
                            : input.memberIds.filter((id) => id !== row.memberId),
                        })
                      }
                    />
                  )}
                </TableCell>
                <TableCell><PersonName name={row.name} photo={row.photo ?? photoOf.get(row.memberId)} size={20} /></TableCell>
                <TableCell className="uw-ops-cohort">{row.cohort ? (/^\d+$/.test(row.cohort) ? `${row.cohort}기` : row.cohort) : ""}</TableCell>
                <TableCell className="uw-num"><LiveNumber value={row.total} /></TableCell>
                <TableCell className="uw-num"><LiveNumber value={row.unreviewed} /></TableCell>
                <TableCell className="uw-num"><LiveNumber value={row.reviewing} /></TableCell>
                <TableCell className="uw-num"><LiveNumber value={row.approved} /></TableCell>
                <TableCell className="uw-num"><LiveNumber value={row.rejected} /></TableCell>
                <TableCell className="uw-num"><LiveNumber value={row.sentThisRound} /></TableCell>
              </TableRow>
            ))}
          </WorkspaceTable>
          </div>
        )}
      </section>
      {preview && (
        <section
          className="uw-ops-section"
          aria-labelledby="uw-ops-preview-title"
        >
          <div className="uw-ops-section-head">
            <div>
              <h2 id="uw-ops-preview-title">배정 미리보기</h2>
              <p>
                현재 배정 가능 <LiveNumber value={preview.eligibleCount} unit="건" /> 중{" "}
                <LiveNumber value={preview.selectedCount} unit="건" />을 선택했어요.
              </p>
            </div>
          </div>
          <WorkspaceTable
            caption="배정 미리보기"
            className="uw-ops-preview-table"
            columns={[
              { key: "company", label: "기업" },
              { key: "member", label: "담당 팀원" },
            ]}
            empty={!preview.items.length}
            emptyTitle="배정할 기업이 없어요."
          >
            {preview.items.map((item) => (
              <TableRow key={item.candidateId}>
                <TableCell className="ds-table-primary">
                  <CompanyName name={item.companyName} domain={item.companyDomain} />
                </TableCell>
                <TableCell>
                  <PersonName name={names.get(item.memberId) ?? "팀원"} photo={photoOf.get(item.memberId)} size={20} />
                </TableCell>
              </TableRow>
            ))}
          </WorkspaceTable>
          <div className="uw-ops-actions">
            <Button
              disabled={busy}
              onClick={async () => {
                if (
                  !(await confirm(
                    `${preview.selectedCount}개 기업을 ${input.memberIds.length}명에게 고정 배정할까요?`,
                    "배정 확정",
                    "확정",
                  ))
                )
                  return;
                void act(async () => {
                  confirmKey.current ??= crypto.randomUUID();
                  await repository.confirmAssignment(
                    preview,
                    input.memberIds,
                    confirmKey.current,
                  );
                  confirmKey.current = null;
                  setPreview(null);
                  await reload();
                  setNotice(`${preview.selectedCount}건을 배정했어요.`);
                });
              }}
            >
              {busy && <Spinner />} 배정 확정
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
