import { App as AntApp, Alert, Button, Empty, List, Popconfirm, Segmented, Select, Skeleton, Tag } from "antd";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AppShell, useAppRole } from "@/components/ui/app-shell";
import { PageHeader } from "@/components/ui/page-header";
import { useSession } from "../lib/useSession";
import {
  discardDraft,
  fetchPublishHistory,
  fetchSite,
  publishSite,
  restoreSite,
  type PublishRecord,
  type Saved,
} from "./api";
import { describeChanges, projectsFromRecords, SITE_PAGES, visibleLists } from "./content";
import "./editor.css";

// /pr/publish — 홈페이지 초안을 실제처럼 보고 공개한다.
// /pr에서 저장한 것·승인한 공개 소개는 초안에만 있다. 오른쪽 iframe은 /site/…?preview=1(site.js 미리보기 모드)이고,
// 편집 화면처럼 postMessage(ghs-data)로 초안 또는 지금 공개된 내용을 보내 그린다.
// [공개]·[되돌리기]는 관리자·PR 팀장만(백엔드 sitePublishAccess). 초안 버리기는 PR팀 전체.
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("ko-KR") : "-");

export default function Publish() {
  const role = useAppRole();
  const session = useSession();
  const navigate = useNavigate();
  const { message } = AntApp.useApp();
  const [saved, setSaved] = useState<Saved | null>(null);
  const [history, setHistory] = useState<PublishRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState<"draft" | "live">("draft");
  const [file, setFile] = useState<string>(SITE_PAGES[0].file);
  const [frameSrc, setFrameSrc] = useState<string>(SITE_PAGES[0].file);
  const frame = useRef<HTMLIFrameElement>(null);

  const load = useCallback(() => {
    fetchSite(true).then(setSaved, (err: Error) => setError(err.message));
    fetchPublishHistory().then(setHistory, () => setHistory([]));
  }, []);

  useEffect(() => {
    if (session === null) navigate("/login", { replace: true });
    if (session) load();
  }, [session, navigate, load]);

  const sendData = useCallback(() => {
    if (!saved) return;
    const shown = version === "draft" ? saved : { ...saved, ...saved.published };
    const visible = visibleLists(shown.content, {
      ...shown,
      projects: projectsFromRecords(shown.publicProjects, shown.content.projects.hidden),
    });
    frame.current?.contentWindow?.postMessage(
      { type: "ghs-data", content: shown.content, projects: visible.projects, people: visible.people, leaders: visible.leaders },
      window.location.origin,
    );
  }, [saved, version]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== frame.current?.contentWindow) return;
      const data = event.data as { type?: string; page?: string };
      if (data.type !== "ghs-ready") return;
      const shown = SITE_PAGES.find((p) => p.page === data.page);
      if (shown) setFile(shown.file);
      sendData();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [sendData]);

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await action();
      message.success(done);
      load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : "처리하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  const changes = saved?.draft.pending ? describeChanges(saved, saved.published) : [];

  if (!session) return null;
  return (
    <AppShell role={role} current="sitePublish">
      <main className="pr-editor">
        <PageHeader
          title="미리보기·공개"
          subtitle="'홈페이지 편집'에서 저장한 초안을 실제 화면처럼 확인하고, 관리자·PR 팀장이 공개합니다."
          actions={
            saved?.canPublish ? (
              <Popconfirm
                title="초안을 ghsnu.com에 공개할까요?"
                description="1분 안에 모든 방문자에게 보입니다. 공개 기록에서 언제든 이전 버전으로 되돌릴 수 있습니다."
                okText="공개"
                cancelText="취소"
                disabled={!saved.draft.pending}
                onConfirm={() => run(publishSite, "공개했습니다.")}
              >
                <Button type="primary" loading={busy} disabled={!saved.draft.pending}>
                  공개
                </Button>
              </Popconfirm>
            ) : undefined
          }
        />
        {error && <Alert type="error" showIcon message={error} />}
        {!saved ? (
          !error && <Skeleton active paragraph={{ rows: 10 }} />
        ) : (
          <div className="pr-editor__body">
            <div className="pr-editor__form pr-group pr-publish">
              <section className="pr-list">
                <h3>공개 대기 중인 변경</h3>
                {!saved.draft.pending ? (
                  <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="공개할 변경이 없습니다. ghsnu.com이 최신입니다." />
                ) : (
                  <>
                    <p className="pr-hint">
                      {saved.draft.updatedBy ?? "누군가"} · {when(saved.draft.updatedAt)} 저장
                    </p>
                    <ul className="pr-publish__changes">
                      {(changes.length ? changes : ["(내용은 같고 저장만 다시 됨)"]).map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                    {!saved.canPublish && <p className="pr-hint">공개는 관리자와 PR 팀장만 할 수 있습니다. 팀장에게 확인을 부탁하세요.</p>}
                    <Popconfirm
                      title="초안을 버리고 지금 공개된 내용으로 돌아갈까요?"
                      okText="버리기"
                      okButtonProps={{ danger: true }}
                      cancelText="취소"
                      onConfirm={() => run(discardDraft, "초안을 버렸습니다.")}
                    >
                      <Button size="small" danger disabled={busy}>
                        초안 버리기
                      </Button>
                    </Popconfirm>
                  </>
                )}
              </section>
              <section className="pr-list">
                <h3>공개 기록</h3>
                <List
                  size="small"
                  locale={{ emptyText: "아직 이 화면에서 공개한 적이 없습니다." }}
                  dataSource={history}
                  renderItem={(record, index) => (
                    <List.Item
                      actions={
                        saved.canPublish && index > 0
                          ? [
                              <Popconfirm
                                key="restore"
                                title="이 버전을 다시 공개할까요?"
                                description="지금 공개된 내용이 이 버전으로 바뀝니다. 초안은 그대로 남습니다."
                                okText="되돌리기"
                                cancelText="취소"
                                onConfirm={() => run(() => restoreSite(record.id), "그 버전으로 되돌렸습니다.")}
                              >
                                <Button size="small" type="link" disabled={busy}>
                                  되돌리기
                                </Button>
                              </Popconfirm>,
                            ]
                          : undefined
                      }
                    >
                      <span>
                        {index === 0 && <Tag color="green">지금</Tag>}
                        {record.kind === "restore" && <Tag>되돌림</Tag>}
                        {when(record.at)} · {record.by ?? "-"}
                      </span>
                    </List.Item>
                  )}
                />
              </section>
            </div>
            <section className="pr-editor__preview-wrap">
              <div className="pr-publish__bar">
                <Segmented
                  value={version}
                  onChange={(value) => {
                    setVersion(value as "draft" | "live");
                    setFrameSrc(file); // 안에서 옮겨 간 페이지 그대로 다른 버전으로
                  }}
                  options={[
                    { value: "draft", label: saved.draft.pending ? "초안 (공개 전)" : "초안 = 공개본" },
                    { value: "live", label: "지금 ghsnu.com" },
                  ]}
                />
                <Select
                  className="pr-editor__page"
                  value={file}
                  options={SITE_PAGES.map((p) => ({ value: p.file, label: p.label }))}
                  onChange={(next) => {
                    setFile(next);
                    setFrameSrc(next);
                  }}
                />
              </div>
              <iframe
                key={`${frameSrc}:${version}`}
                ref={frame}
                className="pr-editor__preview"
                title="홈페이지 미리보기"
                src={`/site/${frameSrc}?preview=1`}
              />
            </section>
          </div>
        )}
      </main>
    </AppShell>
  );
}
