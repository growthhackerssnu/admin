import { Button, Checkbox, Collapse, Input, Select } from "antd";
import type { PublicProject, SiteProjectBlock, WhitepaperOption } from "./content";
import "./editor.css";

// 프로젝트 공개 소개 편집. 여기서 고친 내용은 홈페이지(/site)와 프로젝트 앱의 "공개 소개"에 같이 쓰인다.
// 백서(Notion) 내용은 여기에 불러오지도 보여주지도 않는다 — 연결은 제목으로 고르기만 한다.
// 한 건 양식(PublicProjectFields)은 프로젝트 앱의 수정 요청 창에서도 같이 쓴다(projects/pages/ProjectDetail.tsx).

const BLOCK_TYPES = [
  { value: "heading", label: "소제목" },
  { value: "text", label: "문단" },
  { value: "image", label: "이미지" },
] as const;

function BlocksEditor({ blocks, onChange }: { blocks: SiteProjectBlock[]; onChange: (next: SiteProjectBlock[]) => void }) {
  const set = (index: number, next: SiteProjectBlock) => onChange(blocks.map((b, i) => (i === index ? next : b)));
  const move = (from: number, to: number) => {
    const next = [...blocks];
    next.splice(to, 0, ...next.splice(from, 1));
    onChange(next);
  };
  return (
    <fieldset className="pr-list">
      <legend>본문 ({blocks.length})</legend>
      {blocks.map((block, index) => (
        <div key={index} className="pr-list__item">
          <div className="pr-list__tools">
            <Select
              size="small"
              value={block.type}
              options={[...BLOCK_TYPES]}
              onChange={(type) =>
                set(index, type === "image" ? { type, url: "" } : { type, text: block.type === "image" ? "" : block.text })
              }
            />
            {block.type === "text" && (
              <>
                <Checkbox checked={!!block.bold} onChange={(e) => set(index, { ...block, bold: e.target.checked || undefined })}>굵게</Checkbox>
                <Checkbox checked={!!block.list} onChange={(e) => set(index, { ...block, list: e.target.checked || undefined })}>목록</Checkbox>
              </>
            )}
            <span />
            <Button size="small" type="text" disabled={index === 0} onClick={() => move(index, index - 1)}>↑</Button>
            <Button size="small" type="text" disabled={index === blocks.length - 1} onClick={() => move(index, index + 1)}>↓</Button>
            <Button size="small" type="text" danger onClick={() => onChange(blocks.filter((_, i) => i !== index))}>삭제</Button>
          </div>
          {block.type === "image" ? (
            <Input placeholder="이미지 URL" value={block.url} onChange={(e) => set(index, { ...block, url: e.target.value })} />
          ) : (
            <Input.TextArea autoSize={{ minRows: 1 }} value={block.text} onChange={(e) => set(index, { ...block, text: e.target.value })} />
          )}
        </div>
      ))}
      <Button size="small" onClick={() => onChange([...blocks, { type: "text", text: "" }])}>+ 문단 추가</Button>
    </fieldset>
  );
}

/** 공개 소개 한 건의 내용(목록 이름·제목·썸네일·본문). 백서 연결·숨김은 /pr 목록에서만 고른다. */
export function PublicProjectFields({ record, onChange }: { record: PublicProject; onChange: (next: PublicProject) => void }) {
  return (
    <>
      <label className="pr-field">
        <span>목록 이름 (분기 | 회사, 예: 26-3Q | 워프스페이스)</span>
        <Input value={record.label} onChange={(e) => onChange({ ...record, label: e.target.value })} />
      </label>
      <label className="pr-field">
        <span>프로젝트 제목</span>
        <Input value={record.headline.join(" ")} onChange={(e) => onChange({ ...record, headline: [e.target.value] })} />
      </label>
      <label className="pr-field">
        <span>썸네일 이미지 URL</span>
        <Input value={record.thumbnailUrl ?? ""} onChange={(e) => onChange({ ...record, thumbnailUrl: e.target.value || null })} />
      </label>
      <BlocksEditor blocks={record.blocks} onChange={(blocks) => onChange({ ...record, blocks })} />
    </>
  );
}

export function ProjectsEditor({
  records,
  whitepapers,
  hidden,
  onChange,
  onHiddenChange,
}: {
  records: PublicProject[];
  whitepapers: WhitepaperOption[];
  hidden: string[];
  onChange: (next: PublicProject[]) => void;
  onHiddenChange: (next: string[]) => void;
}) {
  const set = (index: number, next: PublicProject) => onChange(records.map((r, i) => (i === index ? next : r)));
  const norm = (id: string) => id.replace(/-/g, "");
  const linkedIds = new Set(records.map((r) => norm(r.notionPageId)));
  return (
    <fieldset className="pr-list">
      <legend>공개 소개 ({records.length}) · 프로젝트 앱에도 같이 보입니다</legend>
      <Button
        size="small"
        onClick={() =>
          onChange([
            { notionPageId: `pr-${crypto.randomUUID()}`, sourceUrl: "", label: "", nameKo: null, nameEn: null, headline: [""], thumbnailUrl: null, blocks: [{ type: "heading", text: "프로젝트 소개" }, { type: "text", text: "" }] },
            ...records,
          ])
        }
      >
        + 새 프로젝트
      </Button>
      <Collapse
        size="small"
        className="pr-projects"
        items={records.map((record, index) => {
          const linked = whitepapers.find((w) => norm(w.id) === norm(record.notionPageId));
          return {
            key: record.notionPageId,
            label: (
              <span className={hidden.includes(record.notionPageId) ? "pr-projects__hidden" : undefined}>
                {record.label || "(이름 없음)"}
              </span>
            ),
            children: (
              <div className="pr-group">
                <div className="pr-list__tools">
                  <Checkbox
                    checked={!hidden.includes(record.notionPageId)}
                    onChange={(e) =>
                      onHiddenChange(
                        e.target.checked ? hidden.filter((id) => id !== record.notionPageId) : [...hidden, record.notionPageId],
                      )
                    }
                  >
                    홈페이지에 보이기
                  </Checkbox>
                  <span />
                  <Button size="small" type="text" danger onClick={() => onChange(records.filter((_, i) => i !== index))}>
                    삭제
                  </Button>
                </div>
                <label className="pr-field">
                  <span>연결할 백서 (프로젝트 앱에서 이 소개를 보여줄 프로젝트)</span>
                  <Select
                    showSearch
                    allowClear
                    placeholder="연결 안 함"
                    optionFilterProp="label"
                    value={linked?.id}
                    options={whitepapers.map((w) => ({
                      value: w.id,
                      label: `${w.quarter ?? ""} ${w.title}`.trim(),
                      disabled: w.id !== linked?.id && linkedIds.has(norm(w.id)),
                    }))}
                    onChange={(id?: string) => {
                      const nextId = id ?? `pr-${crypto.randomUUID()}`;
                      // 숨김 표시도 새 ID로 옮긴다.
                      if (hidden.includes(record.notionPageId))
                        onHiddenChange(hidden.map((h) => (h === record.notionPageId ? nextId : h)));
                      set(index, { ...record, notionPageId: nextId });
                    }}
                  />
                </label>
                <PublicProjectFields record={record} onChange={(next) => set(index, next)} />
              </div>
            ),
          };
        })}
      />
    </fieldset>
  );
}
