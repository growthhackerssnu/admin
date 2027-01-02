import { useCallback, useEffect, useRef, useState } from "react";
import { Braces, Eye, History, Pencil, Plus, Sparkles, UserRoundPen } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { HeaderIconButton } from "@/components/ui/header-icon-button";
import {
  Field,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useConfirmation } from "@/components/ui/confirmation-dialog";
import { WorkspaceError } from "@/components/ui/workspace-error";
import { WorkspaceStatus } from "@/components/ui/workspace-status";
import { LoadingScreen } from "@/lib/LoadingScreen";
import { HumanReviewApiError } from "./humanReviewApi";
import { TemplateHighlight } from "./TemplateHighlight";
import {
  aiSectionNames,
  insertAtCursor,
  previewSegments,
  pruneAiInstructions,
  templateKindLabels,
  templateKinds,
  unknownAutoFields,
  unnamedTokens,
  type AutoField,
  type MessageTemplate,
  type MessageTemplateData,
  type MessageTemplateKind,
  type MessageTemplateStore,
  type MessageTemplateVersion,
} from "./messageTemplates";

type TemplateForm = Pick<
  MessageTemplate,
  "name" | "subject" | "body" | "aiInstructions"
>;
type CursorField = "subject" | "body";
const fieldIds: Record<CursorField, string> = {
  subject: "tpl-subject",
  body: "tpl-body",
};
const toForm = (template: MessageTemplate): TemplateForm => ({
  name: template.name,
  subject: template.subject,
  body: template.body,
  aiInstructions: { ...template.aiInstructions },
});
const dateTime = (value: string | null) =>
  value
    ? new Date(value).toLocaleString("ko-KR", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "";
const message = (failure: unknown, fallback: string) =>
  failure instanceof Error && failure.message ? failure.message : fallback;

function Preview({ text, autoFields }: { text: string; autoFields: AutoField[] }) {
  return (
    <>
      {previewSegments(text, autoFields).map((segment, index) =>
        segment.kind === "text" ? (
          segment.text
        ) : (
          <mark key={index} data-kind={segment.kind}>
            {segment.text}
          </mark>
        ),
      )}
    </>
  );
}

/** 설정 > 메일 양식. 왼쪽은 경우별 양식 이름, 오른쪽은 편집기. 자리 넣기는 메뉴, 미리보기는 같은 자리에서 전환, 수정 이력은 창으로 연다. */
export function MessageTemplateSettings({
  store,
  data,
  onChange,
  reload,
}: {
  store: MessageTemplateStore;
  data: MessageTemplateData;
  onChange: (data: MessageTemplateData) => void;
  reload: () => Promise<void>;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(
    data.templates[0]?.id ?? null,
  );
  const selected = data.templates.find((item) => item.id === selectedId);
  const [form, setForm] = useState<TemplateForm | null>(
    selected ? toForm(selected) : null,
  );
  const [adding, setAdding] = useState<MessageTemplateKind | null>(null);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const afterMenu = useRef<(() => void) | null>(null);
  const [versions, setVersions] = useState<MessageTemplateVersion[] | null>(
    null,
  );
  const [versionsError, setVersionsError] = useState("");
  const [viewing, setViewing] = useState<number | null>(null);
  const cursor = useRef<{ field: CursorField; start: number; end: number }>({
    field: "body",
    start: Number.MAX_SAFE_INTEGER,
    end: Number.MAX_SAFE_INTEGER,
  });
  // 응답을 못 받은 저장을 다시 눌러도 같은 요청으로 처리되게 키를 유지한다.
  const keys = useRef(new Map<string, string>());
  const { confirm, dialog } = useConfirmation();
  const readOnly = !data.canManage;

  const aiNames = form ? aiSectionNames(form.subject, form.body) : [];
  const unknown = form
    ? unknownAutoFields(form.subject, form.body, data.autoFields)
    : [];
  const unnamed = form ? unnamedTokens(form.subject, form.body) : [];
  const knownFields = new Set(data.autoFields.map((field) => field.name));
  const dirty = Boolean(
    form &&
      selected &&
      (form.name !== selected.name ||
        form.subject !== selected.subject ||
        form.body !== selected.body ||
        aiNames.some(
          (name) =>
            (form.aiInstructions[name] ?? "") !==
            (selected.aiInstructions[name] ?? ""),
        )),
  );
  const missing = form
    ? [
        !form.name.trim() && "이름",
        !form.subject.trim() && "제목",
        !form.body.trim() && "본문",
      ].filter(Boolean)
    : [];

  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => {
      if (dirty) event.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  const loadVersions = useCallback(
    async (template: MessageTemplate | undefined) => {
      setVersionsError("");
      setViewing(null);
      if (!template || template.version === 0 || readOnly) {
        setVersions([]);
        return;
      }
      setVersions(null);
      try {
        setVersions(await store.versions(template.id));
      } catch (failure) {
        setVersions([]);
        setVersionsError(message(failure, "수정 이력을 불러오지 못했어요."));
      }
    },
    [store, readOnly],
  );
  useEffect(() => {
    void loadVersions(data.templates.find((item) => item.id === selectedId));
    // 양식을 바꿀 때만 다시 읽는다. 저장 뒤에는 save가 직접 갱신한다.
  }, [selectedId, loadVersions]);

  const open = (template: MessageTemplate) => {
    setSelectedId(template.id);
    setForm(toForm(template));
    setError("");
    setConflict(false);
    setPreviewing(false);
  };
  const discardConfirmed = async () =>
    !dirty ||
    (await confirm(
      "저장하지 않은 수정이 있어요. 버리고 이동할까요?",
      "수정 버리기",
      "버리기",
    ));
  const keyFor = (signature: string) => {
    if (!keys.current.has(signature))
      keys.current.set(signature, crypto.randomUUID());
    return keys.current.get(signature)!;
  };
  const remember = (
    field: CursorField,
    element: HTMLInputElement | HTMLTextAreaElement,
  ) => {
    cursor.current = {
      field,
      start: element.selectionStart ?? element.value.length,
      end: element.selectionEnd ?? element.value.length,
    };
  };
  /** 마지막으로 커서가 있던 제목·본문 위치에 넣는다. selectInside가 있으면 그 글자를 선택해 둔다. */
  const insert = (text: string, selectInside?: string) => {
    if (!form || readOnly) return;
    const { field, start, end } = cursor.current;
    const result = insertAtCursor(form[field], start, end, text);
    setForm({ ...form, [field]: result.text });
    const insertedAt = result.cursor - text.length;
    const from = selectInside
      ? insertedAt + text.indexOf(selectInside)
      : result.cursor;
    const to = selectInside ? from + selectInside.length : result.cursor;
    cursor.current = { field, start: from, end: to };
    // 메뉴가 닫히며 초점을 버튼으로 돌려놓지 않게, 닫힌 뒤에 편집 칸으로 옮긴다.
    afterMenu.current = () => {
      const element = document.getElementById(fieldIds[field]) as
        | HTMLInputElement
        | HTMLTextAreaElement
        | null;
      element?.focus();
      element?.setSelectionRange(from, to);
    };
  };
  const save = async () => {
    if (!form || !selected) return;
    const input = {
      expectedVersion: selected.version,
      name: form.name.trim(),
      subject: form.subject,
      body: form.body,
      aiInstructions: pruneAiInstructions(form.aiInstructions, aiNames),
    };
    const signature = JSON.stringify([selected.id, input]);
    setBusy(true);
    setError("");
    setConflict(false);
    try {
      const saved = await store.update(selected.id, input, keyFor(signature));
      keys.current.delete(signature);
      onChange({
        ...data,
        templates: data.templates.map((item) =>
          item.id === saved.id ? saved : item,
        ),
      });
      setForm(toForm(saved));
      toast.success("저장했어요. 이후 만드는 초안부터 적용돼요.");
      void loadVersions(saved);
    } catch (failure) {
      const conflicted =
        failure instanceof HumanReviewApiError &&
        failure.code === "VERSION_CONFLICT";
      if (conflicted) keys.current.delete(signature);
      setConflict(conflicted);
      setError(
        conflicted
          ? "다른 사람이 먼저 수정했어요. 최신 내용을 불러온 뒤 다시 저장하세요."
          : message(failure, "양식을 저장하지 못했어요."),
      );
    } finally {
      setBusy(false);
    }
  };
  const create = async (kind: MessageTemplateKind) => {
    const name = newName.trim();
    if (!name) return;
    setBusy(true);
    setError("");
    try {
      const created = await store.create(
        kind,
        name,
        keyFor(JSON.stringify(["create", kind, name])),
      );
      keys.current.delete(JSON.stringify(["create", kind, name]));
      onChange({ ...data, templates: [...data.templates, created] });
      setAdding(null);
      setNewName("");
      open(created);
    } catch (failure) {
      setError(message(failure, "양식을 추가하지 못했어요."));
    } finally {
      setBusy(false);
    }
  };
  const viewed = versions?.find((item) => item.version === viewing) ?? versions?.[0];

  return (
    <div className="uw-tpl">
      {dialog}
      <nav className="uw-tpl-list" aria-label="메일 양식 목록">
        {templateKinds.map((kind) => {
          const items = data.templates.filter((item) => item.kind === kind);
          return (
            <section key={kind} aria-labelledby={`tpl-kind-${kind}`}>
              <div className="uw-tpl-list-head">
                <h3 id={`tpl-kind-${kind}`}>{templateKindLabels[kind]}</h3>
                {!readOnly && (
                  <HeaderIconButton
                    icon={Plus}
                    label="양식 추가"
                    disabled={busy}
                    onClick={async () => {
                      if (!(await discardConfirmed())) return;
                      if (selected) setForm(toForm(selected));
                      setNewName("");
                      setAdding(kind);
                    }}
                  />
                )}
              </div>
              <ul>
                {items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="uw-tpl-item"
                      aria-current={item.id === selectedId ? "true" : undefined}
                      disabled={busy}
                      onClick={async () => {
                        if (item.id === selectedId) return;
                        if (await discardConfirmed()) open(item);
                      }}
                    >
                      <span>{item.name}</span>
                      {item.version === 0 && <WorkspaceStatus tone="warning">비어 있음</WorkspaceStatus>}
                    </button>
                  </li>
                ))}
              </ul>
              {adding === kind && (
                // Enter로 추가, Esc나 빈 채로 벗어나면 취소.
                <form
                  className="uw-tpl-add"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void create(kind);
                  }}
                >
                  <Input
                    aria-label="새 양식 이름"
                    placeholder="양식 이름"
                    autoFocus
                    maxLength={80}
                    value={newName}
                    disabled={busy}
                    onChange={(event) => setNewName(event.target.value)}
                    onKeyDown={(event) => event.key === "Escape" && setAdding(null)}
                    onBlur={() => !newName.trim() && setAdding(null)}
                  />
                </form>
              )}
            </section>
          );
        })}
      </nav>

      {!selected || !form ? null : (
        <div className="uw-tpl-editor">
          <header className="uw-tpl-editor-head">
            <Input
              id="tpl-name"
              className="uw-tpl-name"
              aria-label="양식 이름"
              aria-required="true"
              placeholder="양식 이름"
              maxLength={80}
              value={form.name}
              readOnly={readOnly}
              disabled={busy}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
            />
            <div className="uw-tpl-editor-actions">
              {!readOnly && !previewing && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <HeaderIconButton icon={Braces} label="자리 넣기" disabled={busy} />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    className="uw-tpl-insert"
                    onCloseAutoFocus={(event) => {
                      if (!afterMenu.current) return;
                      event.preventDefault();
                      afterMenu.current();
                      afterMenu.current = null;
                    }}
                  >
                    <DropdownMenuItem onSelect={() => insert("{{AI:구간 이름}}", "구간 이름")}>
                      <Sparkles aria-hidden /> AI가 쓰는 구간
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => insert("{{입력:항목 이름}}", "항목 이름")}>
                      <UserRoundPen aria-hidden /> 담당자가 채울 칸
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    {data.autoFields.map((field) => (
                      <DropdownMenuItem key={field.name} title={field.description} onSelect={() => insert(`{{${field.name}}}`)}>
                        <span>{field.name}</span>
                        <small>{field.sample}</small>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <HeaderIconButton
                icon={previewing ? Pencil : Eye}
                label={previewing ? "편집" : "미리보기"}
                onClick={() => setPreviewing(!previewing)}
              />
              {!readOnly && selected.version > 0 && (
                <HeaderIconButton icon={History} label="수정 이력" onClick={() => setHistoryOpen(true)} />
              )}
              {!readOnly && dirty && (<>
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={async () => {
                      if (
                        await confirm(
                          "저장하지 않은 수정을 버릴까요?",
                          "수정 버리기",
                          "버리기",
                        )
                      ) {
                        setForm(toForm(selected));
                        setError("");
                        setConflict(false);
                      }
                    }}
                  >
                    취소
                  </Button>
                <Button
                  disabled={
                    busy ||
                    missing.length > 0 ||
                    unknown.length > 0 ||
                    unnamed.length > 0
                  }
                  onClick={() => void save()}
                >
                  {busy && <Spinner />} 저장
                </Button>
              </>)}
            </div>
          </header>
          {error && (
            <WorkspaceError
              message={error}
              onRetry={
                conflict
                  ? () =>
                      void reload()
                        .then(() => {
                          setConflict(false);
                          setError("");
                          toast.info("최신 내용을 불러왔어요. 내 수정은 그대로 있어요.");
                          void loadVersions(selected);
                        })
                        .catch((failure) =>
                          setError(
                            message(failure, "양식을 불러오지 못했어요."),
                          ),
                        )
                  : undefined
              }
            />
          )}
          {unknown.length > 0 && (
            <FieldError id="tpl-unknown" role="alert">
              없는 자리예요: {unknown.map((name) => `{{${name}}}`).join(", ")}
            </FieldError>
          )}
          {unnamed.length > 0 && (
            <FieldError role="alert">
              콜론 뒤에 이름을 적어 주세요: {unnamed.join(", ")}
            </FieldError>
          )}
          {previewing ? (
            <div className="uw-tpl-preview">
              <strong><Preview text={form.subject} autoFields={data.autoFields} /></strong>
              <p><Preview text={form.body} autoFields={data.autoFields} /></p>
            </div>
          ) : (
          <>
          <div className="uw-tpl-fields">
            <Field>
              <FieldLabel htmlFor="tpl-subject" required>
                제목
              </FieldLabel>
              <TemplateHighlight value={form.subject} known={knownFields}>
              <Input
                id="tpl-subject"
                aria-required="true"
                aria-invalid={
                  unknownAutoFields(form.subject, "", data.autoFields).length >
                    0 || undefined
                }
                value={form.subject}
                readOnly={readOnly}
                disabled={busy}
                onSelect={(event) => remember("subject", event.currentTarget)}
                onChange={(event) => {
                  remember("subject", event.currentTarget);
                  setForm({ ...form, subject: event.target.value });
                }}
              />
              </TemplateHighlight>
            </Field>
            <Field>
              <FieldLabel htmlFor="tpl-body" required>
                본문
              </FieldLabel>
              <TemplateHighlight value={form.body} known={knownFields} multiline>
              <Textarea
                id="tpl-body"
                className="uw-tpl-body"
                aria-required="true"
                aria-invalid={
                  unknownAutoFields("", form.body, data.autoFields).length >
                    0 || undefined
                }
                aria-describedby={unknown.length ? "tpl-unknown" : undefined}
                rows={16}
                value={form.body}
                readOnly={readOnly}
                disabled={busy}
                onSelect={(event) => remember("body", event.currentTarget)}
                onChange={(event) => {
                  remember("body", event.currentTarget);
                  setForm({ ...form, body: event.target.value });
                }}
              />
              </TemplateHighlight>
            </Field>
          </div>

          {aiNames.length > 0 && (
            <section className="uw-tpl-block" aria-labelledby="tpl-ai-title">
              <h3 id="tpl-ai-title">AI 지시문</h3>
              <div className="uw-tpl-fields">
                {aiNames.map((name, index) => (
                  <Field key={name}>
                    <FieldLabel htmlFor={`tpl-ai-${index}`}>{name}</FieldLabel>
                    <Textarea
                      id={`tpl-ai-${index}`}
                      rows={2}
                      maxLength={2000}
                      value={form.aiInstructions[name] ?? ""}
                      readOnly={readOnly}
                      disabled={busy}
                      onChange={(event) =>
                        setForm({
                          ...form,
                          aiInstructions: { ...form.aiInstructions, [name]: event.target.value },
                        })
                      }
                    />
                  </Field>
                ))}
              </div>
            </section>
          )}
          </>
          )}
        </div>
      )}

      {selected && form && (
        <Dialog open={historyOpen} onOpenChange={(next) => { setHistoryOpen(next); if (!next) setViewing(null); }}>
          <DialogContent className="ds-workspace uw-tpl-history" aria-describedby={undefined}>
            <DialogHeader>
              <DialogTitle>수정 이력</DialogTitle>
            </DialogHeader>
            {versionsError ? (
              <WorkspaceError message={versionsError} onRetry={() => void loadVersions(selected)} />
            ) : versions === null ? (
              <LoadingScreen inline />
            ) : (
              <div className="uw-tpl-history-body">
                <ul>
                  {versions.map((item) => (
                    <li key={item.version}>
                      <button
                        type="button"
                        className="uw-tpl-item"
                        aria-current={item.version === viewed?.version ? "true" : undefined}
                        onClick={() => setViewing(item.version)}
                      >
                        <span>{dateTime(item.createdAt)}</span>
                        <small>{item.createdBy ?? "수정자 미확인"}</small>
                      </button>
                    </li>
                  ))}
                </ul>
                {viewed && (
                  <div className="uw-tpl-version" aria-label={`버전 ${viewed.version} 내용`}>
                    <div className="uw-tpl-preview">
                      <strong>{viewed.subject}</strong>
                      <p>{viewed.body}</p>
                    </div>
                    {Object.entries(viewed.aiInstructions).some(([, text]) => text) && (
                      <dl className="uw-tpl-instructions">
                        {Object.entries(viewed.aiInstructions).filter(([, text]) => text).map(([name, text]) => (
                          <div key={name}>
                            <dt>{name}</dt>
                            <dd>{text}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                    {viewed.version !== selected.version && (
                      <Button
                        className="uw-tpl-restore"
                        disabled={busy}
                        onClick={() => {
                          setForm({
                            ...form,
                            subject: viewed.subject,
                            body: viewed.body,
                            aiInstructions: { ...viewed.aiInstructions },
                          });
                          setPreviewing(false);
                          setHistoryOpen(false);
                          setViewing(null);
                          toast.info("편집기로 불러왔어요. 저장해야 적용돼요.");
                        }}
                      >
                        불러오기
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
