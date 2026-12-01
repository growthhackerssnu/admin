import { EMAIL_ERROR } from "@/lib/email";
import { AppButton as Button } from "@/components/ui/app-button";
import { AppTag as Tag } from "@/components/ui/app-tag";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  App as AntApp,
  Alert,
  Descriptions,
  Form,
  Input,
  Select,
  Skeleton,
  Space,
  Typography,
} from "antd";
import { AppShell } from "@/components/ui/app-shell";
import { LoadingScreen } from "../../lib/LoadingScreen";
import { PersonAvatar } from "../components/PersonAvatar";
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
  toStringArray,
} from "../lib/api";
import { projectPath } from "../../projects/api";
import { useSession } from "../../lib/useSession";
import { signOut } from "../../lib/supabase";
import "./ProfileDetail.css";

// 프로필 상세(/hr/people/:notionPageId) — 조회 모드가 기본, 본인 프로필이면
// "수정하기"로 같은 화면 안에서 편집 모드로 전환한다(ARCHITECTURE.md §12.3,
// §12.3.1). 새 라우트도, Drawer/Modal 오버레이도 아니다.
// mine이면 주소 대신 로그인한 사람의 프로필을 연다(마이페이지 /mypage). aside(me)는 프로필 아래에 붙는다.
export function ProfileDetail({ mine = false, aside }: { mine?: boolean; aside?: (me: Me) => ReactNode } = {}) {
  const params = useParams<{ notionPageId: string }>();
  const session = useSession();
  const navigate = useNavigate();
  const { message } = AntApp.useApp();

  const [me, setMe] = useState<Me>();
  const [person, setPerson] = useState<PersonDetail>();
  const [error, setError] = useState<string>();

  const [mode, setMode] = useState<"view" | "edit">("view");
  const [fieldOptions, setFieldOptions] = useState<FieldOptions>();
  const [submitting, setSubmitting] = useState(false);
  const [form] = Form.useForm<EditRequestFormValues>();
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
        const notionPageId = mine ? meResult.notionPageId : params.notionPageId;
        if (!notionPageId) throw new ApiClientError("NOT_FOUND", "그핵드인 프로필이 아직 연결되지 않았습니다. 관리자에게 문의하세요.");
        const personResult = await getPerson(notionPageId, session.access_token);
        setMe(meResult);
        setPerson(personResult);
      } catch (e) {
        setError(
          e instanceof ApiClientError
            ? e.message
            : "프로필을 불러오지 못했습니다.",
        );
      }
    })();
  }, [session, params.notionPageId, mine]);

  const isOwnProfile = Boolean(
    me && person && me.notionPageId === person.notionPageId,
  );

  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  async function changePhoto(file: File) {
    if (!session || !person) return;
    setUploadingPhoto(true);
    try {
      const profileImageUrl = await uploadProfilePhoto(person.notionPageId, file, session.access_token);
      setPerson({ ...person, profileImageUrl });
      message.success("사진을 바꿨습니다.");
    } catch (e) {
      message.error(e instanceof ApiClientError ? e.message : "사진을 올리지 못했습니다.");
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function enterEditMode() {
    if (!session || !person) return;
    try {
      const [requests, options] = await Promise.all([
        getMyEditRequests(session.access_token),
        getFieldOptions(session.access_token),
      ]);
      const pending = requests.find((r) => r.status === "pending") ?? null;
      setFieldOptions(options);
      form.setFieldsValue(buildInitialFormValues(person, pending));
      setMode("edit");
    } catch (e) {
      message.error(
        e instanceof ApiClientError
          ? e.message
          : "수정 폼을 여는 데 실패했습니다.",
      );
    }
  }

  async function handleSubmit(values: EditRequestFormValues) {
    if (!session) return;
    setSubmitting(true);
    try {
      await submitEditRequest(values, session.access_token);
      message.success("수정 요청을 제출했습니다. 관리자 승인 후 반영됩니다.");
      setMode("view");
    } catch (e) {
      message.error(
        e instanceof ApiClientError ? e.message : "제출에 실패했습니다.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  // 화면 코드 로딩 단계(RouteFallback)와 같은 로딩 화면을 이어서 보여준다(lib/LoadingScreen.tsx).
  if (session === undefined || session === null || (!person && !error)) {
    return <LoadingScreen />;
  }

  if (error || !person || !me) {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <Alert
            type="error"
            showIcon
            message={error ?? "프로필을 불러오지 못했습니다."}
            action={<Button onClick={() => void signOut()}>로그아웃</Button>}
          />
        </div>
      </div>
    );
  }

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
            <PersonAvatar src={person.profileImageUrl} size={phone ? 88 : 120} />
            {/* 본인·관리자·HR 팀장은 사진을 바로 바꾼다(승인 없음). */}
            {(isOwnProfile || me.role === "admin" || me.opsRoles?.includes("HR 팀장")) && (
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
                    if (file) void changePhoto(file);
                  }}
                />
              </label>
            )}
          </div>
          <div>
            <Typography.Title level={3} className="hr-page-title">
              {person.name}
            </Typography.Title>
            <Typography.Text type="secondary">
              {person.cohort}기
              {person.currentCareerOneLine
                ? ` · ${person.currentCareerOneLine}`
                : ""}
            </Typography.Text>
          </div>
        </div>

        {mode === "view" ? (
          <ProfileView
            person={person}
            isOwnProfile={isOwnProfile}
            onEdit={enterEditMode}
            phone={phone}
          />
        ) : (
          <ProfileEditForm
            form={form}
            fieldOptions={fieldOptions}
            submitting={submitting}
            onSubmit={handleSubmit}
            onCancel={() => setMode("view")}
          />
        )}
        {aside?.(me)}
      </main>
    </AppShell>
  );
}

function ProfileView({
  person,
  isOwnProfile,
  onEdit,
  phone,
}: {
  person: PersonDetail;
  isOwnProfile: boolean;
  onEdit: () => void;
  phone: boolean;
}) {
  return (
    <>
      {/* 휴대폰에선 라벨 위·값 아래(vertical)로 쌓아 좁은 폭에서도 읽히게 한다 */}
      <Descriptions
        column={1}
        bordered
        size="small"
        className="section-gap"
        layout={phone ? "vertical" : "horizontal"}
      >
        <Descriptions.Item label="학과">
          {person.department.join(", ") || "-"}
        </Descriptions.Item>
        <Descriptions.Item label="직무 계열">
          {person.jobField.join(", ") || "-"}
        </Descriptions.Item>
        {/* 직책은 읽기 전용 참고 정보(§12.3, 2026-09-28 결정) — 권한 판단엔 안 쓰지만
            화면에 보여주는 건 별개다. 값 없는 일반 회원은 항목 자체를 숨긴다. */}
        {person.position && (
          <Descriptions.Item label="직책">{person.position}</Descriptions.Item>
        )}
        <Descriptions.Item label="LinkedIn">
          {person.linkedin ? (
            <a href={person.linkedin} target="_blank" rel="noreferrer">
              {person.linkedin}
            </a>
          ) : (
            "-"
          )}
        </Descriptions.Item>
        <Descriptions.Item label="이메일">
          {person.email ? (
            <Space>
              {person.email}
              {/* 기본은 Gmail 웹 컴포즈. Android는 Gmail 앱(없으면 웹), iPhone·iPad는 기본 메일 앱
                  (mailto)으로 연다(lib/mailCompose.ts). */}
              <a
                href={gmailWebUrl(person.email)}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => {
                  if (person.email && openMailAppIfPossible(person.email))
                    e.preventDefault();
                }}
              >
                <Button size="small">메일 보내기</Button>
              </a>
            </Space>
          ) : (
            "-"
          )}
        </Descriptions.Item>
      </Descriptions>

      <ProfileSection title="Careers" text={person.careersText} />
      <ProfileSection title="Activities" text={person.activitiesText} />
      <ProjectsSection person={person} />

      {isOwnProfile && (
        <Button type="primary" onClick={onEdit}>
          수정하기
        </Button>
      )}
    </>
  );
}

function ProfileSection({ title, text }: { title: string; text: string }) {
  return (
    <section className="profile-section section-gap">
      <Typography.Title level={5}>{title}</Typography.Title>
      <pre className="profile-section-text">{text || "-"}</pre>
    </section>
  );
}

// 본인이 쓴 Projects 텍스트를 그대로 보여주되, 그핵 프로젝트로 확인된 줄은 그 프로젝트
// 백서(/projects/:id)로 링크한다. 줄 → 프로젝트 매칭은 서버가 한다(projectTextMatch.ts).
// 불릿("- ")은 링크 밖에 둔다.
function ProjectsSection({ person }: { person: PersonDetail }) {
  if (!person.projectsText) return <ProfileSection title="Projects" text="" />;
  return (
    <section className="profile-section section-gap">
      <Typography.Title level={5}>Projects</Typography.Title>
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
                  <Link
                    to={projectPath(projectId)}
                    className="profile-project-link"
                  >
                    {body}
                  </Link>
                </>
              ) : (
                line
              )}
            </Fragment>
          );
        })}
      </pre>
    </section>
  );
}

function ProfileEditForm({
  form,
  fieldOptions,
  submitting,
  onSubmit,
  onCancel,
}: {
  form: ReturnType<typeof Form.useForm<EditRequestFormValues>>[0];
  fieldOptions: FieldOptions | undefined;
  submitting: boolean;
  onSubmit: (values: EditRequestFormValues) => void;
  onCancel: () => void;
}) {
  if (!fieldOptions) return <Skeleton active paragraph={{ rows: 6 }} />;

  return (
    <Form
      form={form}
      layout="vertical"
      onFinish={onSubmit}
      className="section-gap"
    >
      <Form.Item name="email" label="이메일" rules={[{ type: "email", message: EMAIL_ERROR }]}>
        <Input />
      </Form.Item>
      <Form.Item name="linkedin" label="LinkedIn">
        <Input />
      </Form.Item>
      <Form.Item name="currentCareerOneLine" label="현재 커리어">
        <Input />
      </Form.Item>
      <Form.Item
        name="cohort"
        label="기수"
        rules={[{ required: true, message: "기수를 선택하세요." }]}
      >
        <Select
          options={fieldOptions.cohort.map((c) => ({
            value: c,
            label: `${c}기`,
          }))}
        />
      </Form.Item>
      {/* 직무 계열·학과는 목록에 없는 값을 직접 입력해서 추가할 수 있다(mode="tags").
          쉼표는 Notion 옵션 이름에 쓸 수 없어서 구분자로 처리한다. 새 값은 관리자
          승인 후 Notion 옵션으로 만들어진다. */}
      <Form.Item
        name="jobField"
        label="직무 계열"
        extra="여러 개 선택할 수 있어요. 목록에 없으면 직접 입력해서 추가할 수 있어요(승인 후 반영)."
      >
        <Select
          mode="tags"
          tokenSeparators={[","]}
          options={fieldOptions.jobField.map((v) => ({ value: v, label: v }))}
        />
      </Form.Item>
      <Form.Item
        name="department"
        label="학과"
        extra="목록에 없으면 직접 입력해서 추가할 수 있어요(승인 후 반영)."
      >
        <Select
          mode="tags"
          tokenSeparators={[","]}
          options={fieldOptions.department.map((v) => ({ value: v, label: v }))}
        />
      </Form.Item>
      <Form.Item name="team" label="소속팀">
        <Select
          mode="multiple"
          options={fieldOptions.team.map((v) => ({ value: v, label: v }))}
        />
      </Form.Item>
      <Form.Item name="careersText" label="Careers">
        <Input.TextArea rows={4} placeholder="- 회사 | 직무 | 기간" />
      </Form.Item>
      <Form.Item name="activitiesText" label="Activities">
        <Input.TextArea rows={4} />
      </Form.Item>
      <Form.Item name="projectsText" label="Projects">
        <Input.TextArea rows={4} />
      </Form.Item>
      <Space className="profile-form-actions">
        <Button type="primary" htmlType="submit" loading={submitting}>
          제출
        </Button>
        <Button onClick={onCancel} disabled={submitting}>
          취소
        </Button>
      </Space>
    </Form>
  );
}

// 원본 값 위에 "본인의 대기 중인 diff"가 있으면 그 after 값으로 덮어써서
// 프리필한다(직전 초안을 이어서 고치는 형태, §12.3). diff의 key는 서버가
// 쓰는 것과 반드시 같아야 한다(apps/backend/src/hr/lib/editRequests.ts 참고).
function buildInitialFormValues(
  person: PersonDetail,
  pending: EditRequest | null,
): EditRequestFormValues {
  const base: EditRequestFormValues = {
    email: person.email,
    linkedin: person.linkedin,
    currentCareerOneLine: person.currentCareerOneLine,
    cohort: person.cohort,
    jobField: person.jobField,
    department: person.department,
    team: person.team,
    careersText: person.careersText,
    activitiesText: person.activitiesText,
    projectsText: person.projectsText,
  };
  if (!pending) return base;

  const sf = pending.diff.structuredFields;
  const fts = pending.diff.freeTextSections;
  return {
    email: sf["이메일"] ? (sf["이메일"].after as string | null) : base.email,
    linkedin: sf["LinkedIn"]
      ? (sf["LinkedIn"].after as string | null)
      : base.linkedin,
    currentCareerOneLine: sf["현재 커리어"]
      ? (sf["현재 커리어"].after as string | null)
      : base.currentCareerOneLine,
    cohort: sf["기수"] ? (sf["기수"].after as number) : base.cohort,
    // 직무 계열이 단일 값이던 시절 제출된 대기 요청(문자열/null)도 배열로 맞춘다.
    jobField: sf["직무 계열"]
      ? toStringArray(sf["직무 계열"].after)
      : base.jobField,
    department: sf["학과"] ? (sf["학과"].after as string[]) : base.department,
    team: sf["소속팀"] ? (sf["소속팀"].after as string[]) : base.team,
    careersText: fts["careers"]
      ? (fts["careers"].after as string)
      : base.careersText,
    activitiesText: fts["activities"]
      ? (fts["activities"].after as string)
      : base.activitiesText,
    projectsText: fts["projects"]
      ? (fts["projects"].after as string)
      : base.projectsText,
  };
}
