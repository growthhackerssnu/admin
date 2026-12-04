import { WorkspaceStatus } from "@/components/ui/workspace-status";
import {
  PlusIcon,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { TriangleAlertIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AppTag as Tag } from "@/components/ui/app-tag";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Switch } from "@/components/ui/switch";
import { AppButton as Button } from "@/components/ui/app-button";
import { ApiClientError, type QuestFile, type QuestStage, type QuestTrack, type QuestType } from "../hr/lib/api";
import { STAGES, TYPE_ORDER, cohortsOf, isShownByDefault, nextCohort, pastCohortsOf, problemType, type BoardGroup, type QuestItem, type QuestSlot } from "./drafts";

// 퀘스트 보관함 본문: 왼쪽 기수 목록 → 고른 기수의 서류·면접 → 그 안에서 공통 / DA | DS → 유형.
// "이번 기수에 지원자에게 무엇을 줬고 답은 뭐였나"를 한 화면에서 보게 한다.
// 기본은 서버가 고른 최종본(final)만, "전체 파일 보기"를 켜면 작업본·초안·테스트케이스까지 보인다.
// 앱에서 작성한 퀘스트(drafts.ts)도 같은 칸에 "앱에서 작성" 표시로 섞인다. 작성할 수 있는 사람(canEdit)에게는
// "새 기수 추가"가 보이고, 새 기수(드라이브에 원래 자료가 없는 기수)에서만 칸마다 "새 퀘스트" 버튼과 빈 칸을 그린다.
// 지난 기수에는 퀘스트를 더하지 않는다(서버도 막는다 — questDrafts.ts pastCohorts).
// 새 기수는 "기수 삭제"로 그 기수의 앱 작성 퀘스트·첨부를 통째로 지울 수 있다(드라이브에 올린 파일은 남는다).
// 데이터만 받아 그리므로 개발 화면에서 가짜 목록으로도 띄울 수 있다.

const TYPE_LABEL: Partial<Record<QuestType, string>> = { "서류 문제": "문제", "면접 문제": "문제" };
import { TRACK_COLOR } from "@/components/ui/track-tag";
export { TRACK_COLOR };

export function formatLabel(file: QuestFile) {
  if (file.mimeType === "text/markdown") return "앱 문서";
  if (file.mimeType === "application/vnd.google-apps.document") return "문서";
  if (file.mimeType.startsWith("application/vnd.google-apps.")) return "PDF";
  return file.name.split(".").pop()?.toUpperCase() ?? "파일";
}

type Props = {
  groups: BoardGroup[];
  activeId?: string;
  canEdit?: boolean;
  onOpen: (item: QuestItem) => void;
  onPrefetch: (item: QuestItem) => void;
  onNew?: (slot: QuestSlot) => void;
  /** 새 기수의 앱 작성 퀘스트를 모두 지운다. 실패하면 던진다(창이 열린 채 남게). */
  onDeleteCohort?: (cohort: number) => Promise<void>;
};

export function QuestBrowser({ groups, activeId, canEdit = false, onOpen, onPrefetch, onNew, onDeleteCohort }: Props) {
  // "새 기수 추가"로 더한 기수. 그 기수에 퀘스트를 하나 만들면 서버 목록에도 생긴다.
  const [added, setAdded] = useState<number[]>([]);
  const cohorts = cohortsOf(groups, added);
  const [cohort, setCohort] = useState(cohorts[0] ?? 1);
  const [showAll, setShowAll] = useState(false);
  const upcoming = nextCohort(cohorts);
  const past = pastCohortsOf(groups);
  const editable = canEdit && !!onNew && !past.has(cohort);
  const [adding, setAdding] = useState<number | null>(null); // 새 기수 창에 적은 기수(null이면 닫힘)
  const [deleting, setDeleting] = useState<"confirm" | "busy" | null>(null);
  const cohortDrafts = groups.filter((g) => g.cohort === cohort).flatMap((g) => g.files.filter((f) => f.draft));
  const uploadedCount = cohortDrafts.filter((f) => f.draft?.driveFileId).length;

  async function removeCohort() {
    setDeleting("busy");
    try {
      if (cohortDrafts.length > 0 && onDeleteCohort) await onDeleteCohort(cohort);
      setAdded((a) => a.filter((c) => c !== cohort));
      setCohort(cohorts.find((c) => c !== cohort) ?? 1);
      setDeleting(null);
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : "기수를 지우지 못했습니다.");
      setDeleting("confirm");
    }
  }

  function addCohort() {
    if (!adding) return;
    if (past.has(adding)) {
      toast.warning(`${adding}기는 이미 자료가 있는 지난 기수입니다. 다른 기수를 적어 주세요.`);
      return;
    }
    if (!cohorts.includes(adding)) setAdded((a) => [...a, adding]);
    setCohort(adding);
    setAdding(null);
  }

  const shown = (g: BoardGroup) => (showAll ? g.files : g.files.filter(isShownByDefault));
  const stageCount = (c: number, kind: QuestStage) => {
    const g = groups.find((x) => x.cohort === c && x.kind === kind);
    return g ? shown(g).length : 0;
  };
  const current = groups.filter((g) => g.cohort === cohort);
  const finalCount = current.reduce((n, g) => n + g.files.filter(isShownByDefault).length, 0);
  const allCount = current.reduce((n, g) => n + g.files.length, 0);

  // 컴포넌트가 아니라 함수로 그린다 — 렌더마다 새 컴포넌트가 되어 줄이 다시 마운트되지 않게.
  function row(item: QuestItem) {
    return (
      <li key={item.id}>
        <button
          type="button"
          className={`quest-row${activeId === item.id ? " is-active" : ""}${item.final ? "" : " is-extra"}`}
          onClick={() => onOpen(item)}
          onMouseEnter={() => onPrefetch(item)}
          onFocus={() => onPrefetch(item)}
        >
          <span className="quest-row-main">
            <span className="quest-row-title">{item.title}</span>
            {showAll && item.path && <span className="quest-row-path">{item.path}</span>}
          </span>
          {item.draft && <WorkspaceStatus tone="info">앱에서 작성</WorkspaceStatus>}
          {item.draft && item.draft.status === "draft" && <WorkspaceStatus tone="warning">작성 중</WorkspaceStatus>}
          {showAll && !item.final && !item.draft && <WorkspaceStatus>작업본</WorkspaceStatus>}
          <span className="quest-row-format">{formatLabel(item)}</span>
        </button>
      </li>
    );
  }

  function trackBlock(stage: QuestStage, track: QuestTrack, items: QuestItem[]) {
    return (
      <div key={track} className="quest-track">
        <div className="quest-track-head">
          <Tag color={TRACK_COLOR[track]}>{track}</Tag>
          {editable && onNew && (
            <Button size="small" type="text" icon={<PlusIcon size="1em" />} onClick={() => onNew({ cohort, stage, track, type: problemType(stage) })}>
              새 퀘스트
            </Button>
          )}
        </div>
        {items.length === 0 ? (
          <p className="quest-track-empty">자료 없음</p>
        ) : (
          TYPE_ORDER.map((type) => {
            const list = items.filter((i) => i.type === type).sort((a, b) => Number(b.final) - Number(a.final)); // 서버가 경로·이름순으로 준 순서를 지킨다(Quest 1 → Quest 2)
            if (list.length === 0) return null;
            return (
              <div key={type} className="quest-type">
                <div className="quest-type-label">
                  {TYPE_LABEL[type] ?? type}
                  {editable && onNew && (
                    <button type="button" className="quest-type-add" aria-label={`${track} ${type} 새 퀘스트`} onClick={() => onNew({ cohort, stage, track, type })}>
                      <PlusIcon size="1em" />
                    </button>
                  )}
                </div>
                <ul className="quest-list">
                  {list.map(row)}
                </ul>
              </div>
            );
          })
        )}
      </div>
    );
  }

  return (
    <div className="quest-layout">
      <nav className="quest-cohorts" aria-label="기수">
        {canEdit && onNew && (
          <button type="button" className="quest-cohort quest-cohort-new" onClick={() => setAdding(upcoming)}>
            <span className="quest-cohort-name">
              <PlusIcon size="1em" /> 새 기수 추가
            </span>
            <span className="quest-cohort-count">예: {upcoming}기 퀘스트 작성</span>
          </button>
        )}
        {cohorts.map((c) => (
          <button key={c} type="button" className={`quest-cohort${c === cohort ? " is-active" : ""}`} aria-current={c === cohort} onClick={() => setCohort(c)}>
            <span className="quest-cohort-name">{c}기</span>
            <span className="quest-cohort-count">
              {STAGES.filter((s) => stageCount(c, s) > 0)
                .map((s) => `${s} ${stageCount(c, s)}`)
                .join(" · ") || "아직 없음"}
            </span>
          </button>
        ))}
        <Dialog open={adding !== null} onOpenChange={(open) => !open && setAdding(null)}>
          <DialogContent className="sm:max-w-[360px]">
            <DialogHeader>
              <DialogTitle>새 기수 추가</DialogTitle>
            </DialogHeader>
            <p className="quest-new-cohort-hint">퀘스트를 새로 쓸 기수를 적어 주세요. 이미 자료가 있는 지난 기수에는 퀘스트를 추가할 수 없습니다.</p>
            <InputGroup>
              <InputGroupInput
                autoFocus
                type="number"
                inputMode="numeric"
                aria-label="기수"
                min={1}
                max={999}
                step={1}
                value={adding ?? ""}
                onChange={(e) =>
                  setAdding(e.target.value === "" ? upcoming : Math.min(999, Math.max(1, Math.trunc(Number(e.target.value)))))
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) addCohort();
                }}
              />
              <InputGroupAddon align="inline-end">
                <InputGroupText>기</InputGroupText>
              </InputGroupAddon>
            </InputGroup>
            <DialogFooter>
              <Button onClick={() => setAdding(null)}>취소</Button>
              <Button type="primary" onClick={addCohort}>
                추가
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </nav>

      <section className="quest-cohort-view">
        <header className="quest-cohort-head">
          <div className="quest-cohort-title">
            <h2>{cohort}기 퀘스트</h2>
            {editable && onDeleteCohort && (
              <Button size="small" type="text" danger icon={<Trash2 size={14} aria-hidden />} onClick={() => setDeleting("confirm")}>
                기수 삭제
              </Button>
            )}
          </div>
          <label className="quest-all-toggle">
            <Switch checked={showAll} onCheckedChange={setShowAll} />
            전체 파일 보기
            <span className="quest-all-count">
              {showAll ? `전체 ${allCount}개` : `최종본 ${finalCount}개`}
              {!showAll && allCount > finalCount && ` (작업본 등 ${allCount - finalCount}개 숨김)`}
            </span>
          </label>
        </header>
        <Dialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
          <DialogContent className="sm:max-w-[480px]">
            <DialogHeader>
              <DialogTitle>{`${cohort}기를 삭제할까요?`}</DialogTitle>
            </DialogHeader>
            {cohortDrafts.length === 0 ? (
              <p className="quest-new-cohort-hint">이 기수에는 아직 퀘스트가 없습니다. 기수 목록에서만 뺍니다.</p>
            ) : (
              <>
                <p className="quest-new-cohort-hint">앱에서 작성한 퀘스트 {cohortDrafts.length}개와 첨부 파일을 모두 지웁니다. 되돌릴 수 없습니다.</p>
                <ul className="quest-delete-list">
                  {cohortDrafts.map((f) => (
                    <li key={f.id}>
                      {f.draft!.stage} · {f.track} · {f.title}
                      {f.draft!.driveFileId && <WorkspaceStatus>드라이브에 올림</WorkspaceStatus>}
                    </li>
                  ))}
                </ul>
                {uploadedCount > 0 && (
                  <Alert variant="warning">
                    <TriangleAlertIcon />
                    <AlertTitle className="line-clamp-none">{`드라이브에 올린 ${uploadedCount}개는 드라이브에 그대로 남습니다(앱 자료만 지웁니다).`}</AlertTitle>
                    <AlertDescription>
                      지운 뒤에는 그 파일이 드라이브 자료로 보이고, 이 기수는 지난 기수가 되어 다시 퀘스트를 추가할 수 없습니다. 드라이브 파일은 필요하면 직접 지워 주세요.
                    </AlertDescription>
                  </Alert>
                )}
              </>
            )}
            <DialogFooter>
              <Button onClick={() => setDeleting(null)}>취소</Button>
              <Button type="primary" danger loading={deleting === "busy"} onClick={() => void removeCohort()}>
                삭제
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        {canEdit && !editable && <p className="quest-past-hint">지난 기수라 퀘스트를 추가할 수 없습니다. 새 퀘스트는 「새 기수 추가」로 만든 기수에서 작성하세요.</p>}

        {STAGES.map((kind) => {
          const group = current.find((g) => g.kind === kind);
          const items: QuestItem[] = group ? shown(group) : [];
          // 새 기수면 빈 단계·트랙도 그려서 "새 퀘스트"를 누를 자리를 둔다.
          if (items.length === 0 && !editable) return null;
          const of = (t: QuestTrack) => items.filter((i) => i.track === t);
          const hasTracks = editable || of("DA").length + of("DS").length > 0;
          return (
            <section key={kind} className="quest-stage">
              <h3 className="quest-stage-title">{kind}</h3>
              {(editable || of("공통").length > 0) && trackBlock(kind, "공통", of("공통"))}
              {hasTracks && (
                <div className="quest-tracks">
                  {trackBlock(kind, "DA", of("DA"))}
                  {trackBlock(kind, "DS", of("DS"))}
                </div>
              )}
            </section>
          );
        })}
        {!editable && current.every((g) => shown(g).length === 0) && (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>이 기수에는 보여 줄 자료가 없습니다.</EmptyTitle>
            </EmptyHeader>
          </Empty>
        )}
      </section>
    </div>
  );
}
