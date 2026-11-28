import { useState } from "react";
import { Empty, Switch, Tag } from "antd";
import type { QuestFile, QuestGroup, QuestTrack, QuestType } from "../hr/lib/api";

// 퀘스트 보관함 본문: 왼쪽 기수 목록 → 고른 기수의 서류·면접 → 그 안에서 공통 / DA | DS → 유형.
// "이번 기수에 지원자에게 무엇을 줬고 답은 뭐였나"를 한 화면에서 보게 한다.
// 기본은 서버가 고른 최종본(final)만, "전체 파일 보기"를 켜면 작업본·초안·테스트케이스까지 보인다.
// 데이터만 받아 그리므로 개발 화면(quest-dev.html)에서 가짜 목록으로도 띄울 수 있다.

export type QuestItem = QuestFile & { cohort: number };

const TYPE_ORDER: QuestType[] = ["서류 문제", "면접 문제", "모범답안·풀이", "면접 대본", "채점 기준", "지원서 양식", "데이터·코드", "기타"];
const TYPE_LABEL: Partial<Record<QuestType, string>> = { "서류 문제": "문제", "면접 문제": "문제" };
const STAGES = ["서류", "면접"] as const;
export const TRACK_COLOR: Record<QuestTrack, string> = { DA: "blue", DS: "green", 공통: "default" };

export function formatLabel(file: QuestFile) {
  if (file.mimeType === "application/vnd.google-apps.document") return "문서";
  if (file.mimeType.startsWith("application/vnd.google-apps.")) return "PDF";
  return file.name.split(".").pop()?.toUpperCase() ?? "파일";
}

type Props = {
  groups: QuestGroup[];
  activeId?: string;
  onOpen: (item: QuestItem) => void;
  onPrefetch: (item: QuestItem) => void;
};

export function QuestBrowser({ groups, activeId, onOpen, onPrefetch }: Props) {
  const cohorts = [...new Set(groups.map((g) => g.cohort))].sort((a, b) => b - a);
  const [cohort, setCohort] = useState(cohorts[0]);
  const [showAll, setShowAll] = useState(false);

  const shown = (g: QuestGroup) => (showAll ? g.files : g.files.filter((f) => f.final));
  const stageCount = (c: number, kind: (typeof STAGES)[number]) => {
    const g = groups.find((x) => x.cohort === c && x.kind === kind);
    return g ? shown(g).length : 0;
  };
  const current = groups.filter((g) => g.cohort === cohort);
  const finalCount = current.reduce((n, g) => n + g.files.filter((f) => f.final).length, 0);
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
          {showAll && !item.final && <span className="quest-row-badge">작업본</span>}
          <span className="quest-row-format">{formatLabel(item)}</span>
        </button>
      </li>
    );
  }

  function trackBlock(track: QuestTrack, items: QuestItem[]) {
    return (
      <div key={track} className="quest-track">
        <div className="quest-track-head">
          <Tag color={TRACK_COLOR[track]} bordered={false}>
            {track}
          </Tag>
        </div>
        {items.length === 0 ? (
          <p className="quest-track-empty">자료 없음</p>
        ) : (
          TYPE_ORDER.map((type) => {
            const list = items.filter((i) => i.type === type).sort((a, b) => Number(b.final) - Number(a.final)); // 서버가 경로·이름순으로 준 순서를 지킨다(Quest 1 → Quest 2)
            if (list.length === 0) return null;
            return (
              <div key={type} className="quest-type">
                <div className="quest-type-label">{TYPE_LABEL[type] ?? type}</div>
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
                .join(" · ")}
            </span>
          </button>
        ))}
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
          const items: QuestItem[] = group ? shown(group).map((f) => ({ ...f, cohort: group.cohort })) : [];
          if (items.length === 0) return null;
          const of = (t: QuestTrack) => items.filter((i) => i.track === t);
          const hasTracks = of("DA").length + of("DS").length > 0;
          return (
            <section key={kind} className="quest-stage">
              <h3 className="quest-stage-title">{kind}</h3>
              {of("공통").length > 0 && trackBlock("공통", of("공통"))}
              {hasTracks && (
                <div className="quest-tracks">
                  {trackBlock("DA", of("DA"))}
                  {trackBlock("DS", of("DS"))}
                </div>
              )}
            </section>
          );
        })}
        {current.every((g) => shown(g).length === 0) && <Empty description="이 기수에는 보여 줄 자료가 없습니다." />}
      </section>
    </div>
  );
}
