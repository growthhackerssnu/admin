import { useRef, useState } from "react";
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

const dateText = (offsetDays: number) => {
  const day = new Date();
  day.setDate(day.getDate() + offsetDays);
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
};

/** 검토 큐 지표, 대협봇 파이프라인 수도꼭지(수집·자동 제외·조사), 배정 회차. 권한 확인은 설정 페이지가 먼저 한다. */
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
        failure instanceof Error ? failure.message : "요청에 실패했습니다.",
      );
    } finally {
      setBusy(false);
    }
  };
  const names = new Map(members.map((member) => [member.id, member.name]));
  const requestedCount = input.memberIds.length * input.perMemberCount;
  const insufficientQueue = requestedCount > summary.assignable;
  const metrics = [
    { label: "배정 가능", value: summary.assignable },
    { label: "조사 대기·진행", value: summary.researching },
    { label: "조사 오류", value: summary.researchError },
    { label: "이번 분기 발송", value: summary.sentThisRound },
  ];

  return (
    <div className="uw-settings-panel">
      {dialog}
      {error && <WorkspaceError message={error} />}
      {notice && (
        <p className="uw-ops-notice" role="status">
          {notice}
        </p>
      )}
      <section className="uw-ops-section" aria-labelledby="uw-ops-queue-title">
        <div className="uw-ops-section-head">
          <div>
            <h2 id="uw-ops-queue-title">현재 검토 큐</h2>
            <p>배정 가능한 기업만 회차에 포함됩니다.</p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => void act(reload)}
          >
            다시 불러오기
          </Button>
        </div>
        <dl className="uw-ops-metrics">
          {metrics.map((metric) => (
            <div key={metric.label}>
              <dt>{metric.label}</dt>
              <dd>{metric.value}</dd>
            </div>
          ))}
        </dl>
        {summary.researchError > 0 && repository.retryResearchErrors && (
          <p className="uw-ops-link">
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  const result = await repository.retryResearchErrors!();
                  setNotice(`조사 오류 ${result.requeued}건을 조사 대기로 돌렸습니다.${result.skipped ? ` 다시 할 수 없는 오류 ${result.skipped}건은 그대로 둡니다.` : ""}`);
                  await reload();
                })
              }
            >
              조사 오류를 조사 대기로
            </Button>
          </p>
        )}
        {summary.members && summary.members.length > 0 && (
          <table className="uw-ops-members">
            <caption>팀원별 배정</caption>
            <thead>
              <tr>
                <th scope="col">팀원</th>
                <th scope="col">배정</th>
                <th scope="col">검토 전</th>
                <th scope="col">검토 중</th>
                <th scope="col">승인</th>
                <th scope="col">제외</th>
                <th scope="col">이번 분기 발송</th>
              </tr>
            </thead>
            <tbody>
              {summary.members.map((row) => (
                <tr key={row.memberId}>
                  <th scope="row">{row.name}</th>
                  <td>{row.total}</td>
                  <td>{row.unreviewed}</td>
                  <td>{row.reviewing}</td>
                  <td>{row.approved}</td>
                  <td>{row.rejected}</td>
                  <td>{row.sentThisRound}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="uw-ops-link">
          <a href="/dh/settings?section=excluded">
            도메인 자동 제외 {summary.autoExcluded}건 보기
          </a>
        </p>
      </section>
      <PipelineValves repository={repository} summary={summary} reload={reload} onError={setError} />
      <section className="uw-ops-section" aria-labelledby="uw-ops-batch-title">
        <div className="uw-ops-section-head">
          <div>
            <h2 id="uw-ops-batch-title">새 배정 회차</h2>
            <p>
              현재 큐에서 지정한 수만 고정합니다. 이후 들어오는 기업은 이 회차에
              더하지 않습니다.
            </p>
          </div>
        </div>
        <div className="uw-ops-fields">
          <Field>
            <FieldLabel htmlFor="ops-start" required>
              작업 시작일
            </FieldLabel>
            <Input
              id="ops-start"
              aria-required="true"
              type="date"
              value={input.workStartsOn}
              disabled={busy}
              onChange={(event) =>
                changeInput({ ...input, workStartsOn: event.target.value })
              }
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="ops-end" required>
              작업 종료일
            </FieldLabel>
            <Input
              id="ops-end"
              aria-required="true"
              type="date"
              value={input.workEndsOn}
              disabled={busy}
              onChange={(event) =>
                changeInput({ ...input, workEndsOn: event.target.value })
              }
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="ops-count" required>
              팀원당 기업 수
            </FieldLabel>
            <Input
              id="ops-count"
              aria-required="true"
              type="number"
              min={1}
              max={100}
              value={input.perMemberCount}
              disabled={busy}
              onChange={(event) =>
                changeInput({
                  ...input,
                  perMemberCount: Number(event.target.value),
                })
              }
            />
          </Field>
        </div>
        <fieldset className="uw-ops-members">
          <legend>배정할 팀원</legend>
          {members.length ? (
            members.map((member) => (
              <label key={member.id}>
                <input
                  type="checkbox"
                  checked={input.memberIds.includes(member.id)}
                  disabled={busy}
                  onChange={(event) =>
                    changeInput({
                      ...input,
                      memberIds: event.target.checked
                        ? [...input.memberIds, member.id]
                        : input.memberIds.filter((id) => id !== member.id),
                    })
                  }
                />
                {member.name}
              </label>
            ))
          ) : (
            <p>배정 가능한 대외협력 팀원이 없습니다.</p>
          )}
        </fieldset>
        <div className="uw-ops-actions">
          <span>
            {insufficientQueue
              ? `배정 가능 ${summary.assignable}건 · 요청 ${requestedCount}건`
              : `총 ${requestedCount}건 배정`}
          </span>
          <Button
            variant={preview ? "outline" : "default"}
            disabled={
              busy ||
              !input.memberIds.length ||
              !input.workStartsOn ||
              !input.workEndsOn ||
              input.perMemberCount < 1 ||
              insufficientQueue
            }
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
                현재 배정 가능 {preview.eligibleCount}건 중{" "}
                {preview.selectedCount}건을 선택했습니다.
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
            emptyTitle="배정할 기업이 없습니다."
          >
            {preview.items.map((item) => (
              <TableRow key={item.candidateId}>
                <TableCell className="ds-table-primary">
                  {item.companyName}
                </TableCell>
                <TableCell>{names.get(item.memberId) ?? "팀원"}</TableCell>
              </TableRow>
            ))}
          </WorkspaceTable>
          <div className="uw-ops-actions">
            <span>
              {preview.workStartsOn} ~ {preview.workEndsOn}
            </span>
            <Button
              disabled={busy}
              onClick={async () => {
                if (
                  !(await confirm(
                    `${preview.selectedCount}개 기업을 ${input.memberIds.length}명에게 고정 배정할까요?`,
                    "배정 회차 확정",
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
                  setNotice(`${preview.selectedCount}건을 배정했습니다.`);
                });
              }}
            >
              {busy && <Spinner />} 이 회차 확정
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
