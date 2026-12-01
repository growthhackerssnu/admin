import { useCallback, useEffect, useState, type ReactNode } from "react";
import { CircleAlertIcon } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { AppButton as Button } from "@/components/ui/app-button";
import { AppTag as Tag } from "@/components/ui/app-tag";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ProfileChanges, ProjectChanges } from "./Approvals";
import { AppShell, useAppRole } from "@/components/ui/app-shell";
import { PageHeader } from "@/components/ui/page-header";
import { useSession } from "../lib/useSession";
import {
  discardDraft,
  fetchPublishHistory,
  fetchSite,
  fetchStaging,
  promoteStaging,
  publishSite,
  restoreSite,
  type PublishRecord,
  type Saved,
  type StagingStatus,
} from "./api";
import { describeChanges, SITE_PAGES } from "./content";
import "./editor.css";
import { refreshNotifications } from "@/components/ui/use-notifications";

// /pr/publish — 공개 전 홈페이지(staging.ghsnu.com)를 보고 한 번에 공개한다.
// staging.ghsnu.com은 글·사진 초안(/pr에서 저장·승인한 것, site.js ?draft=1)과 staging 브랜치 코드(디자인·기능)를 함께 보여 준다.
// [공개]는 둘 다 운영에 올린다: 초안 공개(sitePublish) + staging → main(src/pr/staging.ts).
// [공개]·[되돌리기]는 관리자·PR 팀장만(백엔드 sitePublishAccess). 초안 버리기는 PR팀 전체.
const HOSTS = { draft: "https://staging.ghsnu.com", live: "https://ghsnu.com" } as const;
const pathOf = (file: string) => (file === "index.html" ? "/" : `/${file.replace(/\.html$/, "")}`);
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("ko-KR") : "-");

export default function Publish() {
  const role = useAppRole();
  const session = useSession();
  const navigate = useNavigate();
  const [saved, setSaved] = useState<Saved | null>(null);
  const [history, setHistory] = useState<PublishRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState<"draft" | "live">("draft");
  const [file, setFile] = useState<string>(SITE_PAGES[0].file);
  const [code, setCode] = useState<StagingStatus | null>(null);
  // 탭: 페이지 변경(공개) · 프로필 변경 · 프로젝트 변경(예전 승인 요청 화면을 합쳤다).
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") ?? "pages";
  // 탭 이름의 숫자(사이드바 배지와 같은 규칙): 페이지 = 글·사진 초안 + staging 코드 변경, 프로필·프로젝트 = 대기 중인 요청.
  // 프로필·프로젝트 숫자는 탭을 열지 않아도 알도록 처음부터 두 탭을 그려 둔다(forceRender).
  const [pendingProfiles, setPendingProfiles] = useState(0);
  const [pendingProjects, setPendingProjects] = useState(0);

  const load = useCallback(() => {
    fetchSite(true).then(setSaved, (err: Error) => setError(err.message));
    fetchStaging().then(setCode, () => setCode(null));
    fetchPublishHistory().then(setHistory, () => setHistory([]));
  }, []);

  useEffect(() => {
    if (session === null) navigate("/login", { replace: true });
    if (session) load();
  }, [session, navigate, load]);

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      const result = await action();
      toast.success(typeof result === "string" ? result : done);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "처리하지 못했습니다.");
    } finally {
      setBusy(false);
      // 공개·초안 버리기 뒤 사이드바의 '공개 대기' 숫자를 바로 맞춘다.
      void refreshNotifications();
    }
  }

  const changes = saved?.draft.pending ? describeChanges(saved, saved.published) : [];
  const commits = code?.ahead ?? [];
  const pending = Boolean(saved?.draft.pending || commits.length);
  // 글 초안 공개와 코드 반영을 한 번에. 코드 쪽은 상황에 따라 "잠시 뒤 다시" 안내가 올 수 있어 그 문구를 보여 준다.
  // 코드 반영: staging이 main보다 뒤처졌으면 서버가 먼저 main을 staging에 합치고 "잠시 뒤 다시"라고 한다(검사가 다시 돈다).
  // 사람이 다시 누르지 않아도 되게, staging에만 있는 커밋이 남아 있는 동안 20초마다 다시 시도한다(최대 5분).
  async function promoteUntilDone() {
    const loadingToast = toast.loading("디자인·기능 변경을 운영에 반영하는 중… 검사가 끝날 때까지 기다립니다.", { duration: Infinity });
    try {
      for (let attempt = 0; attempt < 15; attempt++) {
        const result = await promoteStaging();
        if (!result.ahead.length) return result.result;
        await new Promise((resolve) => setTimeout(resolve, 20_000));
      }
      return "검사가 오래 걸려 아직 반영하지 못했습니다. 몇 분 뒤 다시 눌러 주세요.";
    } finally {
      toast.dismiss(loadingToast);
    }
  }

  async function publishAll() {
    const notes: string[] = [];
    if (saved?.draft.pending) {
      await publishSite();
      notes.push("글·사진을 공개했습니다.");
    }
    if (commits.length) notes.push(await promoteUntilDone());
    return notes.join(" ");
  }
  const url = `${HOSTS[version]}${pathOf(file)}`;

  if (!session) return null;
  return (
    <AppShell role={role} current="sitePublish">
      <main className="pr-editor">
        <PageHeader
          eyebrow="PR"
          title="미리보기·공개"
          subtitle="페이지 변경은 공개 전 홈페이지(staging.ghsnu.com)를 확인하고 관리자·PR 팀장이 공개합니다. 프로필·프로젝트 변경은 PR팀이 승인합니다."
          actions={
            tab === "pages" && saved?.canPublish ? (
              <Confirm
                title="ghsnu.com에 공개할까요?"
                description="글·사진은 1분 안에, 디자인·기능 변경은 몇 분 뒤 보입니다. 글·사진은 공개 기록에서 되돌릴 수 있습니다."
                okText="공개"
                onConfirm={() => run(publishAll, "공개했습니다.")}
              >
                <Button type="primary" loading={busy} disabled={!pending}>
                  공개
                </Button>
              </Confirm>
            ) : undefined
          }
        />
        <Tabs value={tab} onValueChange={(next) => setParams({ tab: next }, { replace: true })}>
          <TabsList>
            <TabsTrigger value="pages">
              <TabLabel text="페이지 변경" count={(saved?.draft.pending ? 1 : 0) + (commits.length ? 1 : 0)} />
            </TabsTrigger>
            <TabsTrigger value="profiles">
              <TabLabel text="프로필 변경" count={pendingProfiles} />
            </TabsTrigger>
            <TabsTrigger value="projects">
              <TabLabel text="프로젝트 변경" count={pendingProjects} />
            </TabsTrigger>
          </TabsList>
          <TabsContent value="pages">
        {error && (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>{error}</AlertTitle>
          </Alert>
        )}
        {!saved ? (
          !error && <Skeleton className="h-64" />
        ) : (
          <div className="pr-editor__body">
            <div className="pr-editor__form pr-group pr-publish">
              <section className="pr-list">
                <h3>공개 대기 중인 변경</h3>
                {!pending && (
                  <Empty className="p-4 md:p-6">
                    <EmptyHeader>
                      <EmptyTitle className="text-sm text-muted-foreground">공개할 변경이 없습니다. ghsnu.com이 최신입니다.</EmptyTitle>
                    </EmptyHeader>
                  </Empty>
                )}
                {commits.length > 0 && (
                  <>
                    <p className="pr-hint">디자인·기능 (개발)</p>
                    <ul className="pr-publish__changes">
                      {commits.map((commit) => (
                        <li key={commit.sha}>{commit.message}</li>
                      ))}
                    </ul>
                  </>
                )}
                {saved.draft.pending && (
                  <>
                    <p className="pr-hint">
                      {saved.draft.updatedBy ?? "누군가"} · {when(saved.draft.updatedAt)} 저장
                    </p>
                    <ul className="pr-publish__changes">
                      {(changes.length ? changes : ["(내용은 같고 저장만 다시 됨)"]).map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>

                    <Confirm
                      title="초안을 버리고 지금 공개된 내용으로 돌아갈까요?"
                      okText="버리기"
                      danger
                      onConfirm={() => run(discardDraft, "초안을 버렸습니다.")}
                    >
                      <Button size="small" danger disabled={busy}>
                        초안 버리기
                      </Button>
                    </Confirm>
                  </>
                )}
                {pending && !saved.canPublish && <p className="pr-hint">공개는 관리자와 PR 팀장만 할 수 있습니다. 팀장에게 확인을 부탁하세요.</p>}
              </section>
              <section className="pr-list">
                <h3>글·사진 공개 기록</h3>
                {history.length === 0 ? (
                  <p className="pr-hint">아직 이 화면에서 공개한 적이 없습니다.</p>
                ) : (
                  <ul className="divide-y divide-border">
                    {history.map((record, index) => (
                      <li key={record.id} className="flex items-center justify-between gap-2 py-2">
                        <span>
                          {index === 0 && <Tag color="green">지금</Tag>}
                          {record.kind === "restore" && <Tag>되돌림</Tag>}
                          {when(record.at)} · {record.by ?? "-"}
                        </span>
                        {saved.canPublish && index > 0 && (
                          <Confirm
                            title="이 버전을 다시 공개할까요?"
                            description="지금 공개된 내용이 이 버전으로 바뀝니다. 초안은 그대로 남습니다."
                            okText="되돌리기"
                            onConfirm={() => run(() => restoreSite(record.id), "그 버전으로 되돌렸습니다.")}
                          >
                            <Button size="small" type="link" disabled={busy}>
                              되돌리기
                            </Button>
                          </Confirm>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
            <section className="pr-editor__preview-wrap">
              <div className="pr-publish__bar">
                <ToggleGroup
                  type="single"
                  variant="outline"
                  value={version}
                  onValueChange={(value) => value && setVersion(value as "draft" | "live")}
                >
                  <ToggleGroupItem value="draft">{pending ? "공개 전" : "공개 전 = 지금"}</ToggleGroupItem>
                  <ToggleGroupItem value="live">지금 ghsnu.com</ToggleGroupItem>
                </ToggleGroup>
                <Select value={file} onValueChange={setFile}>
                  <SelectTrigger className="pr-editor__page">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SITE_PAGES.map((p) => (
                      <SelectItem key={p.file} value={p.file}>
                        {p.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button href={url} target="_blank">
                  새 창
                </Button>
              </div>
              <iframe key={url} className="pr-editor__preview" title="홈페이지 미리보기" src={url} />
            </section>
          </div>
        )}
          </TabsContent>
          <TabsContent value="profiles" forceMount className="data-[state=inactive]:hidden">
            <ProfileChanges onPendingCount={setPendingProfiles} />
          </TabsContent>
          <TabsContent value="projects" forceMount className="data-[state=inactive]:hidden">
            <ProjectChanges onPendingCount={setPendingProjects} />
          </TabsContent>
        </Tabs>
      </main>
    </AppShell>
  );
}

function TabLabel({ text, count }: { text: string; count: number }) {
  return (
    <span>
      {text}
      {count > 0 && <span className="pr-tab-badge">{count}</span>}
    </span>
  );
}

/** 버튼을 누르면 확인 창을 띄우고, 확인하면 onConfirm. 버튼이 disabled면 열리지 않는다. */
function Confirm({
  title,
  description,
  okText,
  danger,
  onConfirm,
  children,
}: {
  title: string;
  description?: string;
  okText: string;
  danger?: boolean;
  onConfirm: () => void;
  children: ReactNode;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{children}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description && <AlertDialogDescription>{description}</AlertDialogDescription>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>취소</AlertDialogCancel>
          <AlertDialogAction variant={danger ? "destructive" : "default"} onClick={onConfirm}>
            {okText}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
