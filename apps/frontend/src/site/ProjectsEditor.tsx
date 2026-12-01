import { useEffect, useRef, useState } from "react";
import { Alert, Button, Checkbox, Collapse, Drawer, Dropdown, Input, Modal, Progress, Select, Tag } from "antd";
import type { TextAreaRef } from "antd/es/input/TextArea";
import type { PublicProject, WhitepaperOption } from "./content";
import { fetchThumbnailCandidates, uploadSiteImage } from "./api";
import { PublicBlocks } from "../projects/components/PublicBlocks";
import {
  EXTRA_SECTIONS,
  TEMPLATE,
  fromSections,
  guideFor,
  introProblems,
  joinLabel,
  pickThumbnails,
  quarterOptions,
  splitLabel,
  textToBody,
  toSections,
  withTemplate,
  type IntroSection,
} from "./publicIntro";
import "./editor.css";

// 프로젝트 공개 소개 편집. 여기서 고친 내용은 홈페이지(/site)와 프로젝트 앱의 "공개 소개"에 같이 쓰인다.
// 백서(Notion) 내용은 여기에 불러오지도 보여주지도 않는다 — 연결은 제목으로 고르기만 한다.
// 한 건 양식(PublicProjectFields)은 프로젝트 앱의 수정 요청 창에서도 같이 쓴다(projects/pages/ProjectDetail.tsx).
// 양식(구역·안내·본문 문법)과 저장 형식(blocks) 변환은 publicIntro.ts.

type EditSection = IntroSection & { key: string };
const QUARTERS = quarterOptions().map((q) => ({ value: q, label: q }));

// 커서가 있는(또는 고른) 줄마다 fn을 적용한다. 빈 줄은 건드리지 않는다.
function editLines(el: HTMLTextAreaElement, body: string, fn: (line: string) => string) {
  const from = body.lastIndexOf("\n", el.selectionStart - 1) + 1;
  const end = body.indexOf("\n", el.selectionEnd);
  const to = end < 0 ? body.length : end;
  const lines = body.slice(from, to).split("\n").map((l) => (l.trim() ? fn(l) : l));
  return body.slice(0, from) + lines.join("\n") + body.slice(to);
}
const togglePrefix = (prefix: string) => (line: string) =>
  line.startsWith(prefix) ? line.slice(prefix.length) : prefix + line.replace(/^(- |> )/, "");
const toggleBold = (line: string) => {
  const [, prefix = "", rest = ""] = line.match(/^(- |> )?(.*)$/) ?? [];
  const m = rest.match(/^\*\*(.+)\*\*$/);
  return prefix + (m ? m[1] : `**${rest}**`);
};

/** 이미지 파일 하나 올리기(진행률·오류 포함). 올린 공개 주소를 돌려주고, 실패하면 null. */
export function useImageUpload(kind: "thumbnail" | "body") {
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const upload = async (file: File | undefined) => {
    if (!file) return null;
    setError(null);
    setProgress(0);
    try {
      return await uploadSiteImage(file, kind, setProgress);
    } catch (e) {
      setError(e instanceof Error ? e.message : "이미지를 올리지 못했습니다.");
      return null;
    } finally {
      setProgress(null);
    }
  };
  return { upload, progress, error };
}

/** 숨긴 파일 선택창. pick()으로 열고, 고른 파일을 onFile로 넘긴다. */
export function useFilePicker(onFile: (file: File) => void) {
  const ref = useRef<HTMLInputElement>(null);
  const input = (
    <input
      ref={ref}
      type="file"
      accept="image/png,image/jpeg,image/webp,image/gif"
      hidden
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) onFile(file);
      }}
    />
  );
  return { input, pick: () => ref.current?.click() };
}

type Mode = "candidates" | "url" | null;

// 썸네일: 왼쪽 미리보기(파일을 끌어다 놓아도 된다) + 파일 올리기 · 기존 썸네일 쓰기 · 주소 입력.
// canUpload는 PR팀 편집기만(올리기는 홈페이지 저장과 같은 권한). 프로젝트 앱 요청 창은 고르기·주소만.
function ThumbnailPicker({ record, onChange, canUpload }: { record: PublicProject; onChange: (next: PublicProject) => void; canUpload: boolean }) {
  // 올리는 사이 다른 칸을 고쳐도 덮어쓰지 않게 가장 최근 값을 쓴다.
  const latest = useRef({ record, onChange });
  latest.current = { record, onChange };
  const setUrl = (thumbnailUrl: string | null) => latest.current.onChange({ ...latest.current.record, thumbnailUrl });
  const { upload, progress, error } = useImageUpload("thumbnail");
  const uploadFile = async (file: File | undefined) => {
    const url = await upload(file);
    if (url) setUrl(url);
  };
  const { input, pick } = useFilePicker((file) => void uploadFile(file));
  const [all, setAll] = useState<Awaited<ReturnType<typeof fetchThumbnailCandidates>>>([]);
  useEffect(() => {
    fetchThumbnailCandidates().then(setAll, () => setAll([]));
  }, []);
  const choices = pickThumbnails(all, record);
  const [mode, setMode] = useState<Mode>(null);
  const [over, setOver] = useState(false);
  const toggle = (next: Mode) => setMode(mode === next ? null : next);
  return (
    <div className="pi-thumbpick">
      <div
        className={`pi-thumbpick__preview${over ? " is-over" : ""}`}
        onDragOver={(e) => {
          if (!canUpload) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          if (!canUpload) return;
          e.preventDefault();
          setOver(false);
          void uploadFile(e.dataTransfer.files[0]);
        }}
      >
        {record.thumbnailUrl ? <img src={record.thumbnailUrl} alt="썸네일 미리보기" /> : <span>{canUpload ? "이미지를 여기에 끌어다 놓기" : "썸네일 없음"}</span>}
      </div>
      <div className="pi-thumbpick__side">
        <div className="pi-toolbar">
          {canUpload && (
            <Button size="small" onClick={pick} loading={progress !== null}>
              파일 올리기
            </Button>
          )}
          {choices.length > 0 && (
            <Button size="small" type={mode === "candidates" ? "primary" : "default"} onClick={() => toggle("candidates")}>
              기존 썸네일 쓰기 ({choices.length})
            </Button>
          )}
          <Button size="small" type={mode === "url" ? "primary" : "default"} onClick={() => toggle("url")}>
            주소 입력
          </Button>
          {record.thumbnailUrl && (
            <Button size="small" type="text" danger onClick={() => setUrl(null)}>
              빼기
            </Button>
          )}
        </div>
        {input}
        {progress !== null && <Progress percent={progress} size="small" />}
        {error && <Alert type="error" showIcon message={error} />}
        {mode === "candidates" && (
          <div className="pi-thumbpick__tiles">
            {choices.map((c) => (
              <button
                type="button"
                key={c.url}
                title={c.label}
                className={`pi-thumbpick__tile${c.url === record.thumbnailUrl ? " is-current" : ""}`}
                onClick={() => setUrl(c.url)}
              >
                <img src={c.url} alt={c.label} loading="lazy" />
                <span>{c.label}</span>
              </button>
            ))}
          </div>
        )}
        {mode === "url" && (
          <Input
            placeholder="https://…/thevc-logo.png"
            value={record.thumbnailUrl ?? ""}
            onChange={(e) => setUrl(e.target.value.trim() || null)}
          />
        )}
        <span className="pr-hint">{canUpload ? "PNG·JPG·WEBP·GIF, 10MB까지 · 600px로 줄여 저장합니다." : "기존 썸네일을 고르거나 이미지 주소를 넣으세요."}</span>
      </div>
    </div>
  );
}

function SectionCard({
  section,
  index,
  count,
  onChange,
  onMove,
  onRemove,
  canUpload,
}: {
  canUpload: boolean;
  section: EditSection;
  index: number;
  count: number;
  onChange: (next: EditSection) => void;
  onMove: (to: number) => void;
  onRemove: () => void;
}) {
  const ref = useRef<TextAreaRef>(null);
  const guide = guideFor(section.title);
  const required = !!guide?.required;
  const edit = (fn: (el: HTMLTextAreaElement) => string) => {
    const el = ref.current?.resizableTextArea?.textArea;
    if (el) onChange({ ...section, body: fn(el) });
  };
  // 이미지 주소를 커서 자리에 한 줄로 넣는다. 올리는 사이 고친 글을 덮지 않게 가장 최근 값을 쓴다.
  const latest = useRef({ section, onChange });
  latest.current = { section, onChange };
  const insertImage = (url: string) => {
    const el = ref.current?.resizableTextArea?.textArea;
    const { section: s, onChange: change } = latest.current;
    const at = el ? el.selectionEnd : s.body.length;
    const before = s.body.slice(0, at).replace(/\s*$/, "");
    const after = s.body.slice(at).replace(/^\s*/, "");
    change({ ...s, body: [before, url, after].filter(Boolean).join("\n\n") });
  };
  const { upload, progress, error } = useImageUpload("body");
  const { input, pick } = useFilePicker((file) => void upload(file).then((url) => url && insertImage(url)));
  const [pasting, setPasting] = useState<string | null>(null);
  const blocks = textToBody(section.body);
  return (
    <section className="pi-card">
      <header className="pi-card__head">
        {guide ? (
          <h3>{section.title}</h3>
        ) : (
          <Input
            className="pi-card__title"
            placeholder="구역 이름 (예: 참고 자료)"
            value={section.title}
            onChange={(e) => onChange({ ...section, title: e.target.value })}
          />
        )}
        {required ? <Tag color="red">필수</Tag> : <Tag>선택</Tag>}
        <span className="pi-spacer" />
        <Button size="small" type="text" disabled={index === 0} onClick={() => onMove(index - 1)} aria-label="위로">
          ↑
        </Button>
        <Button size="small" type="text" disabled={index === count - 1} onClick={() => onMove(index + 1)} aria-label="아래로">
          ↓
        </Button>
        {!required && (
          <Button size="small" type="text" danger onClick={onRemove}>
            구역 빼기
          </Button>
        )}
      </header>
      {guide && <p className="pi-card__guide">{guide.guide}</p>}
      <div className="pi-card__body">
        <div className="pi-card__write">
          <div className="pi-toolbar">
            <Button size="small" onClick={() => edit((el) => editLines(el, section.body, togglePrefix("- ")))}>
              • 목록
            </Button>
            <Button size="small" onClick={() => edit((el) => editLines(el, section.body, toggleBold))}>
              <b>굵게</b>
            </Button>
            <Button size="small" onClick={() => edit((el) => editLines(el, section.body, togglePrefix("> ")))}>
              ❝ 인용
            </Button>
            <Dropdown
              trigger={["click"]}
              menu={{
                items: [
                  ...(canUpload ? [{ key: "file", label: "파일 올리기" }] : []),
                  { key: "url", label: "주소 붙여넣기" },
                ],
                onClick: ({ key }) => (key === "file" ? pick() : setPasting("")),
              }}
            >
              <Button size="small" loading={progress !== null}>
                이미지 추가
              </Button>
            </Dropdown>
            {input}
            {guide && !section.body.trim() && !guide.placeholder.startsWith("http") && (
              <Button size="small" type="link" onClick={() => onChange({ ...section, body: guide.placeholder })}>
                예시로 시작하기
              </Button>
            )}
          </div>
          {progress !== null && <Progress percent={progress} size="small" />}
          {error && <Alert type="error" showIcon message={error} />}
          <Modal
            open={pasting !== null}
            title="이미지 주소 붙여넣기"
            okText="넣기"
            cancelText="취소"
            okButtonProps={{ disabled: !pasting?.trim() }}
            onCancel={() => setPasting(null)}
            onOk={() => {
              if (pasting?.trim()) insertImage(pasting.trim());
              setPasting(null);
            }}
            destroyOnClose
          >
            <Input autoFocus placeholder="https://…/image.png" value={pasting ?? ""} onChange={(e) => setPasting(e.target.value)} />
          </Modal>
          <Input.TextArea
            ref={ref}
            autoSize={{ minRows: 6 }}
            placeholder={guide?.placeholder ?? "한 줄이 한 문단입니다."}
            value={section.body}
            onChange={(e) => onChange({ ...section, body: e.target.value })}
          />
        </div>
        <div className="pi-card__preview notion-body" aria-label="미리보기">
          {blocks.length ? (
            <PublicBlocks blocks={[{ type: "heading", text: section.title || "구역 이름" }, ...blocks]} />
          ) : (
            <p className="pi-empty">왼쪽에 쓰면 홈페이지에 보일 모습이 여기에 나옵니다.</p>
          )}
        </div>
      </div>
    </section>
  );
}

/** 공개 소개 한 건의 내용(기본 정보 + 양식 구역). 백서 연결·숨김은 /pr 목록에서만 고른다.
 *  열 때 한 번 blocks를 구역으로 나누고, 고칠 때마다 blocks로 다시 합쳐 onChange로 올린다
 *  (다른 소개를 열려면 key를 바꿔 새로 그린다). */
export function PublicProjectFields({
  record,
  onChange,
  canUpload = false,
}: {
  record: PublicProject;
  onChange: (next: PublicProject) => void;
  // 이미지 파일 올리기(PR팀 편집기만 — 홈페이지 저장과 같은 권한).
  canUpload?: boolean;
}) {
  const [sections, setSections] = useState<EditSection[]>(() =>
    withTemplate(toSections(record.blocks)).map((s) => ({ ...s, key: crypto.randomUUID() })),
  );
  const setAll = (next: EditSection[]) => {
    setSections(next);
    onChange({ ...record, blocks: fromSections(next) });
  };
  const label = splitLabel(record.label);
  const setLabel = (quarter: string | undefined, side: boolean) => onChange({ ...record, label: joinLabel(quarter, side, label.name) });
  const present = new Set(sections.map((s) => s.title));
  const problems = introProblems(record.headline, sections);

  return (
    <div className="pi-editor">
      <section className="pi-card">
        <header className="pi-card__head">
          <h3>기본 정보</h3>
        </header>
        <div className="pi-basics">
          <label className="pr-field">
            <span>기업명 (한글)</span>
            <Input
              placeholder="더브이씨"
              value={record.nameKo ?? ""}
              onChange={(e) => {
                const nameKo = e.target.value;
                const next = { ...record, nameKo: nameKo || null };
                // 목록 이름 뒤쪽이 기업명과 같았으면 같이 바꾼다(영문 이름을 쓰던 예전 소개는 그대로 둔다).
                if (!label.name || label.name === (record.nameKo ?? "")) next.label = joinLabel(label.quarter, label.side, nameKo);
                onChange(next);
              }}
            />
          </label>
          <label className="pr-field">
            <span>기업명 (영문)</span>
            <Input placeholder="THE VC" value={record.nameEn ?? ""} onChange={(e) => onChange({ ...record, nameEn: e.target.value || null })} />
          </label>
          <div className="pr-field">
            <span>분기</span>
            <div className="pi-row">
              <Select
                allowClear
                showSearch
                placeholder="26-3Q"
                className="pi-quarter"
                options={QUARTERS}
                value={label.quarter}
                onChange={(q?: string) => setLabel(q, label.side)}
              />
              <Checkbox checked={label.side} disabled={!label.quarter} onChange={(e) => setLabel(label.quarter, e.target.checked)}>
                Side 프로젝트
              </Checkbox>
            </div>
          </div>
          <label className="pr-field">
            <span>목록 이름 (분기·기업명으로 자동으로 채워집니다)</span>
            <Input placeholder="26-2Q | 더브이씨" value={record.label} onChange={(e) => onChange({ ...record, label: e.target.value })} />
          </label>
          <label className="pr-field pi-basics__wide">
            <span>한 줄 제목 (필수 · 홈페이지 카드와 상세 맨 위에 크게 보입니다 · 줄을 바꾸면 여러 줄 제목)</span>
            <Input.TextArea
              autoSize={{ minRows: 1 }}
              placeholder="LLM 기반 R&D 과제 및 기업 정보 요약 파이프라인 구축"
              value={record.headline.join("\n")}
              onChange={(e) => onChange({ ...record, headline: e.target.value.split("\n") })}
            />
          </label>
          <div className="pr-field pi-basics__wide">
            <span>썸네일 (기업 로고 · 예: 더브이씨 로고)</span>
            <ThumbnailPicker record={record} onChange={onChange} canUpload={canUpload} />
          </div>
        </div>
      </section>

      <p className="pi-syntax">
        <b>쓰는 법</b> 한 줄이 한 문단 · <code>- 목록</code> · <code>**줄 전체 굵게**</code> · <code>&gt; 인용</code> · 이미지는
        주소만 한 줄에(또는 이미지 추가) · 기호를 글자 그대로 쓰려면 맨 앞에 <code>\</code>
      </p>

      {sections.map((section, index) => (
        <SectionCard
          key={section.key}
          section={section}
          index={index}
          count={sections.length}
          onChange={(next) => setAll(sections.map((s, i) => (i === index ? next : s)))}
          onMove={(to) => {
            const next = [...sections];
            next.splice(to, 0, ...next.splice(index, 1));
            setAll(next);
          }}
          onRemove={() => setAll(sections.filter((_, i) => i !== index))}
          canUpload={canUpload}
        />
      ))}

      <Dropdown
        trigger={["click"]}
        menu={{
          items: [
            ...[...TEMPLATE, ...EXTRA_SECTIONS]
              .filter((g) => !present.has(g.title))
              .map((g) => ({ key: g.title, label: g.title })),
            { key: "", label: "직접 입력…" },
          ],
          onClick: ({ key }) => {
            const add = { title: key, body: "", key: crypto.randomUUID() };
            // PM 소회를 맨 끝에 두는 게 양식이라 새 구역은 그 앞에 넣는다.
            const pm = sections.findIndex((s) => s.title === "PM 소회");
            const at = pm < 0 ? sections.length : pm;
            setAll([...sections.slice(0, at), add, ...sections.slice(at)]);
          },
        }}
      >
        <Button block type="dashed">
          + 구역 추가 (주제별 세부 프로세스·프로젝트별 성과·참고문헌·직접 입력)
        </Button>
      </Dropdown>

      {problems.length > 0 && (
        <Alert
          type="warning"
          showIcon
          message="아직 채울 곳이 있어요"
          description={
            <ul className="pi-problems">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          }
        />
      )}
    </div>
  );
}

/** 승인 요청 전 확인(빈 배열이면 통과). */
export const publicProjectProblems = (record: PublicProject) => introProblems(record.headline, toSections(record.blocks));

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
  const [editing, setEditing] = useState<number | null>(null);
  const set = (index: number, next: PublicProject) => onChange(records.map((r, i) => (i === index ? next : r)));
  const norm = (id: string) => id.replace(/-/g, "");
  const linkedIds = new Set(records.map((r) => norm(r.notionPageId)));
  const current = editing === null ? undefined : records[editing];
  return (
    <fieldset className="pr-list">
      <legend>공개 소개 ({records.length}) · 프로젝트 앱에도 같이 보입니다</legend>
      <Button
        size="small"
        onClick={() => {
          onChange([
            { notionPageId: `pr-${crypto.randomUUID()}`, sourceUrl: "", label: "", nameKo: null, nameEn: null, headline: [""], thumbnailUrl: null, blocks: [] },
            ...records,
          ]);
          setEditing(0);
        }}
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
                <p className="pr-hint">{record.headline.join(" ") || "(한 줄 제목 없음)"}</p>
                <Button type="primary" onClick={() => setEditing(index)}>
                  소개 내용 편집
                </Button>
              </div>
            ),
          };
        })}
      />
      <Drawer
        open={!!current}
        width="min(1280px, 100vw)"
        title={current?.label || "새 프로젝트 공개 소개"}
        onClose={() => setEditing(null)}
        extra={<span className="pr-hint">고친 내용은 위쪽 저장 버튼을 눌러야 반영됩니다.</span>}
        destroyOnClose
      >
        {current && editing !== null && (
          <PublicProjectFields key={editing} record={current} onChange={(next) => set(editing, next)} canUpload />
        )}
      </Drawer>
    </fieldset>
  );
}
