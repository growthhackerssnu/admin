import { App as AntApp, Alert, Button, Empty, List, Popconfirm, Segmented, Select, Skeleton } from "antd";
import { useEffect, useState } from "react";
import { AppShell, useAppRole } from "@/components/ui/app-shell";
import { PageHeader } from "@/components/ui/page-header";
import { fetchStaging, promoteStaging, type StagingStatus } from "./api";
import { SITE_PAGES } from "./content";
import "./editor.css";

// /pr/staging — 코드 변경(디자인·기능)을 운영 전에 본다.
// staging 브랜치는 staging.ghsnu.com(Vercel 브랜치 도메인)과 Cloud Run staging 태그 백엔드로 배포된다.
// 운영 DB를 같이 쓰므로 보이는 내용(글·멤버·프로젝트)은 운영과 같고, 코드만 다르다.
// [운영 반영]은 staging을 main에 머지한다(관리자·PR 팀장). 글 수정 공개는 /pr/publish.
const HOSTS = { staging: "https://staging.ghsnu.com", live: "https://ghsnu.com" } as const;
const pathOf = (file: string) => (file === "index.html" ? "/" : `/${file.replace(/\.html$/, "")}`);

export default function Staging() {
  const role = useAppRole();
  const { message } = AntApp.useApp();
  const [status, setStatus] = useState<StagingStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [host, setHost] = useState<keyof typeof HOSTS>("staging");
  const [file, setFile] = useState<string>(SITE_PAGES[0].file);

  useEffect(() => {
    fetchStaging().then(setStatus, (err: Error) => setError(err.message));
  }, []);

  async function promote() {
    setBusy(true);
    try {
      setStatus(await promoteStaging());
      message.success("운영에 반영했습니다. 몇 분 뒤 ghsnu.com에 보입니다.");
    } catch (err) {
      message.error(err instanceof Error ? err.message : "반영하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  const url = `${HOSTS[host]}${pathOf(file)}`;
  return (
    <AppShell role={role} current="siteStaging">
      <main className="pr-editor">
        <PageHeader
          title="스테이징"
          subtitle="운영(ghsnu.com)에 올리기 전 코드 변경을 staging.ghsnu.com에서 먼저 봅니다. 글 수정 공개는 '미리보기·공개'에서 합니다."
          actions={
            status?.canPromote && status.configured ? (
              <Popconfirm
                title="스테이징을 운영에 반영할까요?"
                description="staging의 변경이 main에 머지되고, 몇 분 뒤 ghsnu.com과 백엔드에 배포됩니다."
                okText="운영 반영"
                cancelText="취소"
                disabled={!status.ahead.length}
                onConfirm={() => void promote()}
              >
                <Button type="primary" loading={busy} disabled={!status.ahead.length}>
                  운영 반영
                </Button>
              </Popconfirm>
            ) : undefined
          }
        />
        {error && <Alert type="error" showIcon message={error} />}
        <div className="pr-editor__body">
          <div className="pr-editor__form pr-group pr-publish">
            <section className="pr-list">
              <h3>운영에 아직 없는 변경</h3>
              {!status ? (
                !error && <Skeleton active />
              ) : !status.configured ? (
                <p className="pr-hint">
                  GitHub 연결(GITHUB_STAGING_TOKEN)이 아직 없어 목록을 못 불러옵니다.{" "}
                  <a href={status.compareUrl} target="_blank" rel="noreferrer">
                    GitHub에서 보기
                  </a>
                </p>
              ) : !status.ahead.length ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="스테이징과 운영이 같습니다." />
              ) : (
                <List
                  size="small"
                  dataSource={status.ahead}
                  renderItem={(commit) => (
                    <List.Item>
                      <span>
                        {commit.message}
                        <br />
                        <small className="pr-hint">
                          {commit.author ?? "-"} · {commit.date ? new Date(commit.date).toLocaleString("ko-KR") : "-"} · {commit.sha}
                        </small>
                      </span>
                    </List.Item>
                  )}
                />
              )}
              {status && !status.canPromote && <p className="pr-hint">운영 반영은 관리자와 PR 팀장만 할 수 있습니다.</p>}
            </section>
          </div>
          <section className="pr-editor__preview-wrap">
            <div className="pr-publish__bar">
              <Segmented
                value={host}
                onChange={(value) => setHost(value as keyof typeof HOSTS)}
                options={[
                  { value: "staging", label: "스테이징" },
                  { value: "live", label: "운영 (ghsnu.com)" },
                ]}
              />
              <Select
                className="pr-editor__page"
                value={file}
                options={SITE_PAGES.map((p) => ({ value: p.file, label: p.label }))}
                onChange={setFile}
              />
              <Button href={url} target="_blank">
                새 창
              </Button>
            </div>
            <iframe key={url} className="pr-editor__preview" title="스테이징 미리보기" src={url} />
          </section>
        </div>
      </main>
    </AppShell>
  );
}
