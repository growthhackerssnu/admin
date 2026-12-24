import { AppButton as Button } from "@/components/ui/app-button";
import { AppTag as Tag } from "@/components/ui/app-tag";
import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { TabBar, TabBarItem } from "@/components/ui/tab-bar";
import { toast } from "sonner";
import { CircleAlertIcon, MailIcon, TreePine } from "lucide-react";
import { APP_PATH } from "@dhbot/ui-shell";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { FieldError } from "@/components/ui/field";
import { InlineCell, InlineMenu } from "@/components/ui/inline-edit";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ChipPicker, TagPicker } from "../../projects/components/ChipPicker";
import { AppShell } from "@/components/ui/app-shell";
import { LoadingScreen } from "../../lib/LoadingScreen";
import { RoundAvatar } from "@/components/ui/person-avatar";
import { gmailWebUrl, openMailAppIfPossible } from "../lib/mailCompose";
import { PHONE_QUERY, useMediaQuery } from "../lib/useMediaQuery";
import {
  ApiClientError,
  getFieldOptions,
  getMe,
  getMyEditRequests,
  getPerson,
  PHOTO_TYPES,
  submitEditRequest,
  uploadProfilePhoto,
  type EditRequest,
  type EditRequestFormValues,
  type FieldOptions,
  type Me,
  type PersonDetail,
} from "../lib/api";
import { buildInitialFormValues, isPendingField, pendingPhoto, splitTags, validateProfileValues, parseStudentId } from "./profileEdit";
import { projectPath } from "../../projects/api";
import { LinkMention } from "@/components/ui/link-mention";
import { useSession } from "../../lib/useSession";
import { signOut } from "../../lib/supabase";
import "./ProfileDetail.css";

// 저장 결과: null = 제출됨, "" = 실패(토스트로 이미 알림), 그 밖의 글자 = 칸 아래에 보여줄 검사 오류.
type SaveField = (patch: Partial<EditRequestFormValues>) => Promise<string | null>;

// 프로필 상세(/hr/people/:notionPageId) — 본인 프로필이면 보이는 자리에서 바로 고친다(칸을 누르면 입력칸,
// Enter·바깥 클릭으로 제출, Esc로 취소). 고친 값은 예전 수정 폼과 같은 "수정 요청"으로 올라가 관리자
// 승인 후 반영된다(ARCHITECTURE.md §12.3, §12.3.1). 승인 전까지는 고친 값에 "승인 대기"를 붙여 보여준다.
// mine이면 주소 대신 로그인한 사람의 프로필을 연다(마이페이지 /mypage).
// tabs(me)를 주면 이름 아래에 `프로필` 탭과 그 탭들을 둔다(?tab=키, 처음엔 프로필).
export type ProfileTab = { key: string; label: string; count?: number; node: ReactNode };
export function ProfileDetail({ mine = false, tabs }: { mine?: boolean; tabs?: (me: Me) => ProfileTab[] } = {}) {
  const params = useParams<{ notionPageId: string }>();
  const [search, setSearch] = useSearchParams();
  const session = useSession();
  const navigate = useNavigate();

  const [me, setMe] = useState<Me>();
  const [person, setPerson] = useState<PersonDetail>();
  const [error, setError] = useState<string>();

  const [fieldOptions, setFieldOptions] = useState<FieldOptions>();
  const [pending, setPending] = useState<EditRequest | null>(null);
  const phone = useMediaQuery(PHONE_QUERY);

  useEffect(() => {
    if (session === undefined) return;
    if (session === null) {
      navigate("/login", { replace: true });
      return;
    }
    if (!mine && !params.notionPageId) return;
    (async () => {
      try {
        const meResult = await getMe(session.access_token, session.user.id);
        // 관리자는 그핵드인 프로필이 없다 — 마이페이지 자리가 관리자 화면이다(계정 전환 직후 등).
        if (mine && meResult.role === "admin") {
          navigate(APP_PATH.admin, { replace: true });
          return;
        }
        const notionPageId = mine ? meResult.notionPageId : params.notionPageId;
        if (!notionPageId) throw new ApiClientError("NOT_FOUND", "그핵드인 프로필이 아직 연결되지 않았어요. 관리자에게 문의하세요.");
        const personResult = await getPerson(notionPageId, session.access_token);
        setMe(meResult);
        setPerson(personResult);
      } catch (e) {
        setError(
          e instanceof ApiClientError
            ? e.message
            : "프로필을 불러오지 못했어요.",
        );
      }
    })();
  }, [session, params.notionPageId, mine]);

  const isOwnProfile = Boolean(
    me && person && me.notionPageId === person.notionPageId,
  );

  // 본인 프로필이면 고칠 준비: 선택지와 내 대기 중인 요청(고친 값을 이어서 보여주고 이어서 고친다).
  useEffect(() => {
    if (!isOwnProfile || !session) return;
    Promise.all([getMyEditRequests(session.access_token), getFieldOptions(session.access_token)]).then(
      ([requests, options]) => {
        setPending(requests.find((r) => r.status === "pending") ?? null);
        setFieldOptions(options);
      },
      (e) => toast.error(e instanceof ApiClientError ? e.message : "수정 정보를 불러오지 못했어요."),
    );
  }, [isOwnProfile, session]);

  const editable = isOwnProfile && Boolean(fieldOptions);
  const values = editable && person ? buildInitialFormValues(person, pending) : undefined;
  // 제출은 한 번에 하나씩, 직전 제출 결과 위에 쌓는다(서버는 매번 폼 전체로 대기 요청을 덮어쓴다).
  const latest = useRef(values);
  latest.current = values;
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  const saveField: SaveField = (patch) => {
    const run = chain.current.then(async () => {
      if (!session || !person || !latest.current) return "";
      const next = { ...latest.current, ...patch };
      const invalid = validateProfileValues(next);
      if (invalid) return invalid;
      try {
        const saved = await submitEditRequest(next, session.access_token);
        latest.current = buildInitialFormValues(person, saved);
        setPending(saved);
        toast.success("수정 요청을 제출했어요. 관리자 승인 후 반영돼요.");
        return null;
      } catch (e) {
        toast.error(e instanceof ApiClientError ? e.message : "제출에 실패했어요.");
        return "";
      }
    });
    chain.current = run;
    return run;
  };

  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  // 칸 저장과 같은 줄에 세운다: 둘 다 대기 요청 하나를 고치므로 겹치면 한쪽이 사라진다.
  function changePhoto(file: File) {
    setUploadingPhoto(true);
    chain.current = chain.current.then(async () => {
      if (!session || !person) return;
      try {
        const { profileImageUrl, editRequest } = await uploadProfilePhoto(person.notionPageId, file, session.access_token);
        if (editRequest) {
          setPending(editRequest);
          toast.success("수정 요청을 제출했어요. 관리자 승인 후 반영돼요.");
        } else {
          setPerson({ ...person, profileImageUrl });
          toast.success("사진을 바꿨어요.");
        }
      } catch (e) {
        toast.error(e instanceof ApiClientError ? e.message : "사진을 올리지 못했어요.");
      } finally {
        setUploadingPhoto(false);
      }
    });
  }

  // 화면 코드 로딩 단계(RouteFallback)와 같은 로딩 화면을 이어서 보여준다(lib/LoadingScreen.tsx).
  if (session === undefined || session === null || (!person && !error)) {
    return <LoadingScreen />;
  }

  if (error || !person || !me) {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>{error ?? "프로필을 불러오지 못했어요."}</AlertTitle>
            <AlertDescription>
              <Button onClick={() => void signOut()}>로그아웃</Button>
            </AlertDescription>
          </Alert>
        </div>
      </div>
    );
  }

  // 본인 프로필은 승인 대기 중인 값을 보여준다(고친 대로 보이게).
  const shown: PersonDetail = values ? { ...person, ...values } : person;
  const isPending = (field: keyof EditRequestFormValues) => editable && isPendingField(pending, field);
  const newPhoto = isOwnProfile ? pendingPhoto(pending) : null;
  const extra = tabs?.(me) ?? [];
  const asked = search.get("tab");
  const tab = asked && extra.some((t) => t.key === asked) ? asked : "profile";

  return (
    <AppShell role={me.role} current={mine ? "mypage" : "hr"}>
      <main>
        {!mine && (
          <div className="section-gap">
            <Link to="/hr/directory">← 디렉토리로</Link>
          </div>
        )}

        <div className="profile-header section-gap">
          <div className="profile-photo">
            <RoundAvatar square src={newPhoto ?? person.profileImageUrl} size={phone ? 88 : 120} />
            {/* 본인 사진은 승인 뒤에 바뀐다. 관리자·PR 팀장은 다른 사람 사진을 바로 바꾼다. */}
            {(isOwnProfile || me.role === "admin" || me.opsRoles?.includes("PR 팀장")) && (
              <label className="profile-photo-upload">
                {uploadingPhoto ? "올리는 중…" : "사진 바꾸기"}
                <input
                  type="file"
                  accept={PHOTO_TYPES.join(",")}
                  hidden
                  disabled={uploadingPhoto}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) changePhoto(file);
                  }}
                />
              </label>
            )}
          </div>
          <div>
            <h3 className="hr-page-title flex flex-wrap items-center gap-2">
              {person.name}
              {newPhoto && <Tag color="gold" className="profile-pending-badge">사진 승인 대기</Tag>}
            </h3>
            {editable && fieldOptions ? (
              <span className="profile-subtitle text-muted-foreground">
                <CohortField
                  value={shown.cohort}
                  options={fieldOptions.cohort}
                  pending={isPending("cohort")}
                  onSave={(cohort) => saveField({ cohort })}
                />
                <span aria-hidden>·</span>
                <InlineField
                  label="현재 커리어"
                  pending={isPending("currentCareerOneLine")}
                  editor={(close) => (
                    <TextEditor
                      initial={shown.currentCareerOneLine ?? ""}
                      placeholder="예: 회사 · 직무"
                      onSave={(v) => saveField({ currentCareerOneLine: v })}
                      onClose={close}
                    />
                  )}
                >
                  {shown.currentCareerOneLine || <span className="profile-placeholder">현재 커리어 추가</span>}
                </InlineField>
              </span>
            ) : (
              <span className="text-muted-foreground">
                {person.cohort}기
                {person.currentCareerOneLine
                  ? ` · ${person.currentCareerOneLine}`
                  : ""}
              </span>
            )}
            {/* 트리 꾸미기: 19·20기 프로필에, 19·20기·마스터에게만(hr/tree/TreePage.tsx). */}
            {me.treeAccess && (person.cohort === 19 || person.cohort === 20) && (
              <Link to={`/hr/people/${person.notionPageId}/tree`} className="profile-tree-link">
                <TreePine aria-hidden />
                트리 꾸미기
              </Link>
            )}
          </div>
        </div>

        {extra.length > 0 && (
          <TabBar indicator={tab} label="마이페이지" className="section-gap">
            {[{ key: "profile", label: "프로필" } as Pick<ProfileTab, "key" | "label" | "count">, ...extra].map((t) => (
              <TabBarItem key={t.key} active={t.key === tab} count={t.count} onClick={() => setSearch(t.key === "profile" ? {} : { tab: t.key }, { replace: true })}>
                {t.label}
              </TabBarItem>
            ))}
          </TabBar>
        )}
        {tab !== "profile" ? extra.find((t) => t.key === tab)?.node : (<>

        {/* 휴대폰에선 라벨 위·값 아래로 쌓아 좁은 폭에서도 읽히게 한다(hr/theme.css) */}
        <dl className="hr-descriptions section-gap">
          <dt>학과/학번</dt>
          <dd>
            {/* dd가 flex라 사이 공백이 사라진다: 한 span 안에서 글줄로 흐르게(학과와 학번 사이 띄어쓰기). */}
            <span>
            <InlineField
              editable={editable}
              label="학과"
              pending={isPending("department")}
              editor={(close) => (
                <ChipsEditor
                  initial={shown.department}
                  onSave={(v) => saveField({ department: splitTags(v) })}
                  onClose={close}
                  render={(value, onChange) => (
                    <TagPicker options={fieldOptions?.department ?? []} value={value} onChange={onChange} />
                  )}
                />
              )}
            >
              {shown.department.join(", ") || "-"}
            </InlineField>{" "}
            <InlineField
              editable={editable}
              label="학번"
              pending={isPending("studentId")}
              editor={(close) => (
                <TextEditor
                  initial={shown.studentId != null ? String(shown.studentId).padStart(2, "0") : ""}
                  placeholder="예: 21"
                  onSave={async (v) => {
                    const studentId = parseStudentId(v);
                    return studentId === undefined ? "학번은 두 자리 숫자로 적어 주세요(예: 21)." : saveField({ studentId });
                  }}
                  onClose={close}
                />
              )}
            >
              {shown.studentId != null ? (
                `${String(shown.studentId).padStart(2, "0")}학번`
              ) : editable ? (
                <span className="profile-placeholder">학번 추가</span>
              ) : null}
            </InlineField>
            </span>
          </dd>
          <dt>직무 계열</dt>
          <dd>
            <InlineField
              editable={editable}
              label="직무 계열"
              pending={isPending("jobField")}
              editor={(close) => (
                <ChipsEditor
                  initial={shown.jobField}
                  onSave={(v) => saveField({ jobField: splitTags(v) })}
                  onClose={close}
                  render={(value, onChange) => (
                    <TagPicker options={fieldOptions?.jobField ?? []} value={value} onChange={onChange} />
                  )}
                />
              )}
            >
              {shown.jobField.join(", ") || "-"}
            </InlineField>
          </dd>
          {/* 소속팀은 본인이 고칠 때만 보여준다(예전 수정 폼에만 있던 항목). */}
          {editable && (
            <>
              <dt>소속팀</dt>
              <dd>
                <InlineField
                  label="소속팀"
                  pending={isPending("team")}
                  editor={(close) => (
                    <ChipsEditor
                      initial={shown.team}
                      onSave={(team) => saveField({ team })}
                      onClose={close}
                      render={(value, onChange) => (
                        <ChipPicker
                          options={(fieldOptions?.team ?? []).map((v) => ({ value: v, label: v }))}
                          value={value}
                          onChange={onChange}
                        />
                      )}
                    />
                  )}
                >
                  {shown.team.join(", ") || "-"}
                </InlineField>
              </dd>
            </>
          )}
          {/* 직책은 읽기 전용 참고 정보(§12.3, 2026-09-28 결정) — 권한 판단엔 안 쓰지만
              화면에 보여주는 건 별개다. 값 없는 일반 회원은 항목 자체를 숨긴다. */}
          {person.position && (
            <>
              <dt>직책</dt>
              <dd>{person.position}</dd>
            </>
          )}
          <dt>LinkedIn</dt>
          <dd>
            <InlineField
              editable={editable}
              label="LinkedIn"
              pending={isPending("linkedin")}
              editor={(close) => (
                <TextEditor
                  initial={shown.linkedin ?? ""}
                  placeholder="https://www.linkedin.com/in/…"
                  onSave={(v) => saveField({ linkedin: v })}
                  onClose={close}
                />
              )}
            >
              {shown.linkedin ? (
                <a
                  className="profile-icon-link"
                  href={shown.linkedin.startsWith("http") ? shown.linkedin : `https://${shown.linkedin}`}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="LinkedIn 열기"
                  title={shown.linkedin}
                >
                  <LinkedinMark />
                </a>
              ) : (
                "-"
              )}
            </InlineField>
          </dd>
          <dt>이메일</dt>
          <dd>
            <InlineField
              editable={editable}
              label="이메일"
              pending={isPending("email")}
              editor={(close) => (
                <TextEditor
                  initial={shown.email ?? ""}
                  type="email"
                  onSave={(v) => saveField({ email: v })}
                  onClose={close}
                />
              )}
            >
              {shown.email ? (
                <span className="inline-flex flex-wrap items-center gap-2">
                  {shown.email}
                  {/* 메일 아이콘: 기본은 Gmail 웹 컴포즈. Android는 Gmail 앱(없으면 웹), iPhone·iPad는 기본 메일 앱
                      (mailto)으로 연다(lib/mailCompose.ts). */}
                  <a
                    className="profile-icon-link"
                    href={gmailWebUrl(shown.email)}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="메일 보내기"
                    title="메일 보내기"
                    onClick={(e) => {
                      if (shown.email && openMailAppIfPossible(shown.email))
                        e.preventDefault();
                    }}
                  >
                    <MailIcon aria-hidden />
                  </a>
                </span>
              ) : (
                "-"
              )}
            </InlineField>
          </dd>
        </dl>

        <ProfileSection
          title="Careers"
          text={shown.careersText}
          edit={editable ? { pending: isPending("careersText"), placeholder: "- 회사 | 직무 | 기간", onSave: (careersText) => saveField({ careersText }) } : undefined}
        />
        <ProfileSection
          title="Activities"
          text={shown.activitiesText}
          edit={editable ? { pending: isPending("activitiesText"), onSave: (activitiesText) => saveField({ activitiesText }) } : undefined}
        />
        <ProfileSection
          title="Projects"
          text={shown.projectsText}
          edit={editable ? { pending: isPending("projectsText"), onSave: (projectsText) => saveField({ projectsText }) } : undefined}
        >
          {/* 승인 대기 중인 Projects 글에는 서버의 줄별 프로젝트 링크가 안 맞으므로 글만 보여준다. */}
          {!isPending("projectsText") && person.projectsText && <ProjectsText person={person} />}
        </ProfileSection>
        </>)}
      </main>
    </AppShell>
  );
}

// 보기 자리 그대로 고치는 칸. 누르거나(링크·버튼은 제외) Enter·Space로 편집을 연다.
// 고칠 수 없으면 값만 그린다 — 읽기 전용으로 보는 사람에게는 아무 표시도 없다.
function InlineField({
  editable = true,
  label,
  pending,
  block,
  editor,
  children,
}: {
  editable?: boolean;
  label: string;
  pending?: boolean;
  block?: boolean;
  editor: (close: () => void) => ReactNode;
  children: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  if (!editable) return <>{children}</>;
  const Box = block ? "div" : "span";
  if (editing) return <Box className="profile-inline-editor">{editor(() => setEditing(false))}</Box>;
  return (
    <Box
      role="button"
      tabIndex={0}
      title={`${label} 고치기`}
      className={`inline-edit-cell profile-editable${block ? " profile-editable-block" : ""}`}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("a, button")) return;
        setEditing(true);
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
        e.preventDefault();
        setEditing(true);
      }}
    >
      <Box className="profile-editable-value">{children}</Box>
      {pending && <PendingBadge />}
    </Box>
  );
}

function PendingBadge() {
  return <Tag color="gold" className="profile-pending-badge">승인 대기</Tag>;
}

// 편집 칸 공통: 바뀐 게 없으면 그냥 닫고, 제출이 끝나면 닫는다. 검사 오류·실패면 열어 둔 채로 남긴다.
// Esc로 닫은 뒤 늦게 오는 blur는 무시한다.
function useDraft<T>(initial: T, onSave: (value: T) => Promise<string | null>, onClose: () => void) {
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const closed = useRef(false);
  const close = () => {
    closed.current = true;
    onClose();
  };
  const commit = async () => {
    if (closed.current || saving) return;
    if (JSON.stringify(draft) === JSON.stringify(initial)) return close();
    setSaving(true);
    const result = await onSave(draft);
    setSaving(false);
    if (result === null) close();
    else setError(result || undefined);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  };
  const change = (next: T) => {
    setDraft(next);
    setError(undefined);
  };
  return { draft, change, error, saving, commit, onKeyDown };
}

function TextEditor({
  initial,
  multiline,
  type,
  placeholder,
  onSave,
  onClose,
}: {
  initial: string;
  multiline?: boolean;
  type?: string;
  placeholder?: string;
  onSave: (value: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const { draft, change, error, saving, commit, onKeyDown } = useDraft(initial, onSave, onClose);
  const common = {
    autoFocus: true,
    value: draft,
    placeholder,
    disabled: saving,
    "aria-invalid": Boolean(error) || undefined,
    onBlur: () => void commit(),
  };
  return (
    <>
      {multiline ? (
        <Textarea
          {...common}
          rows={4}
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            onKeyDown(e);
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void commit();
          }}
        />
      ) : (
        <Input
          {...common}
          type={type}
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            onKeyDown(e);
            if (e.key === "Enter" && !e.nativeEvent.isComposing) void commit();
          }}
        />
      )}
      {error && <FieldError>{error}</FieldError>}
    </>
  );
}

// 칩(학과·직무 계열·소속팀): 칸 밖으로 포커스가 나가면 제출한다. 목록이 열려 있으면 첫 Esc는 목록만 닫는다(ChipPicker).
function ChipsEditor({
  initial,
  render,
  onSave,
  onClose,
}: {
  initial: string[];
  render: (value: string[], onChange: (value: string[]) => void) => ReactNode;
  onSave: (value: string[]) => Promise<string | null>;
  onClose: () => void;
}) {
  const { draft, change, error, commit, onKeyDown } = useDraft(initial, onSave, onClose);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.querySelector("input")?.focus(), []);
  return (
    <div
      ref={box}
      onKeyDown={onKeyDown}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) void commit();
      }}
    >
      {render(draft, change)}
      {error && <FieldError>{error}</FieldError>}
    </div>
  );
}

// 기수: 누르면 기수 목록이 뜨고, 고르면 바로 제출한다(회원 관리 표의 칸 편집과 같은 InlineCell).
function CohortField({
  value,
  options,
  pending,
  onSave,
}: {
  value: number;
  options: number[];
  pending: boolean;
  onSave: (cohort: number) => Promise<string | null>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <InlineCell
      open={open}
      onOpenChange={setOpen}
      editable
      label="기수 고치기"
      content={
        <div className="max-h-72 overflow-y-auto">
          <InlineMenu
            current={String(value)}
            items={options.map((c) => ({ value: String(c), label: `${c}기` }))}
            onPick={(v) => {
              setOpen(false);
              if (Number(v) !== value) void onSave(Number(v)).then((err) => err && toast.error(err));
            }}
          />
        </div>
      }
    >
      <span className="profile-editable">
        {value === null || value === undefined ? "기수 선택" : `${value}기`}
        {pending && <PendingBadge />}
        </span>
    </InlineCell>
  );
}

function ProfileSection({
  title,
  text,
  edit,
  children,
}: {
  title: string;
  text: string;
  edit?: { pending: boolean; placeholder?: string; onSave: (value: string) => Promise<string | null> };
  children?: ReactNode;
}) {
  return (
    <section className="profile-section section-gap">
      <h5 className="profile-section-title">{title}</h5>
      <InlineField
        editable={Boolean(edit)}
        block
        label={title}
        pending={edit?.pending}
        editor={(close) => (
          <TextEditor multiline initial={text} placeholder={edit?.placeholder} onSave={edit!.onSave} onClose={close} />
        )}
      >
        {children || <pre className="profile-section-text">{text || "-"}</pre>}
      </InlineField>
    </section>
  );
}

// 본인이 쓴 Projects 텍스트를 그대로 보여주되, 그핵 프로젝트로 확인된 줄은 그 프로젝트
// 백서(/projects/:id)로 링크한다. 줄 → 프로젝트 매칭은 서버가 한다(projectTextMatch.ts).
// 불릿("- ")은 링크 밖에 둔다.
function ProjectsText({ person }: { person: PersonDetail }) {
  return (
    <pre className="profile-section-text">
      {person.projectsText.split("\n").map((line, i) => {
        const projectId = person.projectsTextLinks[i];
        const [, bullet = "", body = line] =
          line.match(/^(\s*-\s+)?(.*)$/) ?? [];
        return (
          <Fragment key={i}>
            {i > 0 && "\n"}
            {projectId ? (
              <>
                {bullet}
                <LinkMention to={projectPath(projectId)} icon={person.projectsTextThumbs?.[i]}>
                  {body}
                </LinkMention>
              </>
            ) : (
              line
            )}
          </Fragment>
        );
      })}
    </pre>
  );
}

// LinkedIn 로고(lucide에 브랜드 아이콘이 없다).
function LinkedinMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden fill="currentColor">
      <path d="M4.98 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5ZM3 9.75h4v11H3v-11Zm6.5 0h3.8v1.5h.06c.53-.95 1.83-1.95 3.77-1.95 4.03 0 4.77 2.5 4.77 5.75v5.7h-4v-5.05c0-1.2-.02-2.75-1.7-2.75-1.7 0-1.95 1.3-1.95 2.66v5.14h-4v-11Z" />
    </svg>
  );
}
