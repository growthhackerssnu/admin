import { useState } from "react";
import { Empty, Switch, Tag } from "antd";
import { PlusOutlined } from "@ant-design/icons";
import { AppButton as Button } from "@/components/ui/app-button";
import type { QuestFile, QuestStage, QuestTrack, QuestType } from "../hr/lib/api";
import { STAGES, TYPE_ORDER, cohortsOf, isShownByDefault, nextCohort, problemType, type BoardGroup, type QuestItem, type QuestSlot } from "./drafts";

// 퀘스트 보관함 본문: 왼쪽 기수 목록 → 고른 기수의 서류·면접 → 그 안에서 공통 / DA | DS → 유형.
// "이번 기수에 지원자에게 무엇을 줬고 답은 뭐였나"를 한 화면에서 보게 한다.
// 기본은 서버가 고른 최종본(final)만, "전체 파일 보기"를 켜면 작업본·초안·테스트케이스까지 보인다.
// 앱에서 작성한 퀘스트(drafts.ts)도 같은 칸에 "앱에서 작성" 표시로 섞인다. 작성할 수 있는 사람(canEdit)에게는
// "N+1기 만들기"와 칸마다 "새 퀘스트" 버튼이 보이고, 빈 칸도 그려 둔다.
// 데이터만 받아 그리므로 개발 화면에서 가짜 목록으로도 띄울 수 있다.

const TYPE_LABEL: Partial<Record<QuestType, string>> = { "서류 문제": "문제", "면접 문제": "문제" };
export const TRACK_COLOR: Record<QuestTrack, string> = { DA: "blue", DS: "green", 공통: "default" };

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
};

export function QuestBrowser({ groups, activeId, canEdit = false, onOpen, onPrefetch, onNew }: Props) {
  // "N+1기 만들기"로 추가한 기수. 그 기수에 퀘스트를 하나 만들면 서버 목록에도 생긴다.
  const [added, setAdded] = useState<number[]>([]);
  const cohorts = cohortsOf(groups, added);
  const [cohort, setCohort] = useState(cohorts[0] ?? 1);
  const [showAll, setShowAll] = useState(false);
  const upcoming = nextCohort(cohorts);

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
          {item.draft && <span className="quest-row-badge is-app">앱에서 작성</span>}
          {item.draft && item.draft.status === "draft" && <span className="quest-row-badge is-wip">작성 중</span>}
          {showAll && !item.final && !item.draft && <span className="quest-row-badge">작업본</span>}
          <span className="quest-row-format">{formatLabel(item)}</span>
        </button>
      </li>
    );
  }

  function trackBlock(stage: QuestStage, track: QuestTrack, items: QuestItem[]) {
    return (
      <div key={track} className="quest-track">
        <div className="quest-track-head">
          <Tag color={TRACK_COLOR[track]} bordered={false}>
            {track}
          </Tag>
          {canEdit && onNew && (
            <Button size="small" type="text" icon={<PlusOutlined />} onClick={() => onNew({ cohort, stage, track, type: problemType(stage) })}>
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
                  {canEdit && onNew && (
                    <button type="button" className="quest-type-add" aria-label={`${track} ${type} 새 퀘스트`} onClick={() => onNew({ cohort, stage, track, type })}>
                      <PlusOutlined />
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
        {canEdit && onNew && (
          <button
            type="button"
            className="quest-cohort quest-cohort-new"
            onClick={() => {
              setAdded((a) => [...a, upcoming]);
              setCohort(upcoming);
            }}
          >
            <span className="quest-cohort-name">
              <PlusOutlined /> {upcoming}기 만들기
            </span>
            <span className="quest-cohort-count">새 기수 퀘스트 작성</span>
          </button>
        )}
      </nav>

      <section className="quest-cohort-view">
        <header className="quest-cohort-head">
          <h2>{cohort}기 퀘스트</h2>
          <label className="quest-all-toggle">
            <Switch size="small" checked={showAll} onChange={setShowAll} />
            전체 파일 보기
            <span className="quest-all-count">
              {showAll ? `전체 ${allCount}개` : `최종본 ${finalCount}개`}
              {!showAll && allCount > finalCount && ` (작업본 등 ${allCount - finalCount}개 숨김)`}
            </span>
          </label>
        </header>

        {STAGES.map((kind) => {
          const group = current.find((g) => g.kind === kind);
          const items: QuestItem[] = group ? shown(group) : [];
          // 작성할 수 있으면 빈 단계·트랙도 그려서 "새 퀘스트"를 누를 자리를 둔다.
          if (items.length === 0 && !canEdit) return null;
          const of = (t: QuestTrack) => items.filter((i) => i.track === t);
          const hasTracks = canEdit || of("DA").length + of("DS").length > 0;
          return (
            <section key={kind} className="quest-stage">
              <h3 className="quest-stage-title">{kind}</h3>
              {(canEdit || of("공통").length > 0) && trackBlock(kind, "공통", of("공통"))}
              {hasTracks && (
                <div className="quest-tracks">
                  {trackBlock(kind, "DA", of("DA"))}
                  {trackBlock(kind, "DS", of("DS"))}
                </div>
              )}
            </section>
          );
        })}
        {!canEdit && current.every((g) => shown(g).length === 0) && <Empty description="이 기수에는 보여 줄 자료가 없습니다." />}
      </section>
    </div>
  );
}
