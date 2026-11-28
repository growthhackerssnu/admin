import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Alert, Collapse, Empty, Modal, Typography, message } from "antd";
import { AppShell, useAppRole } from "@/components/ui/app-shell";
import { LoadingScreen } from "../lib/LoadingScreen";
import { useSession } from "../lib/useSession";
import { ApiClientError, getQuestFile, getQuests, type QuestFile, type QuestGroup } from "../hr/lib/api";
import { PageHeader } from "@/components/ui/page-header";

// /hr/quests — HR 과거 퀘스트(리크루팅 과제) 보관함. 원본은 official 계정 드라이브에 있고,
// 운영 서버 서비스 계정(admin-backend-run)으로 읽어 온다. 지원자 제출물·채점 결과는 서버가
// 걸러서 보내지 않는다(apps/backend/src/hr/lib/quests.ts). 서버 캐시가 10분이라 드라이브
// 변경은 최대 10분 늦게 보인다.
//
// 파일은 Authorization을 붙여 받아야 해서 새 탭 링크 대신 blob으로 받는다. PDF(구글 문서·
// 슬라이드·시트는 서버가 PDF로 바꿔 준다)와 이미지는 모달로 보여주고, 나머지는 내려받는다.

const TYPE_LABELS: Record<string, string> = {
  "application/vnd.google-apps.document": "문서",
  "application/vnd.google-apps.presentation": "슬라이드",
  "application/vnd.google-apps.spreadsheet": "시트",
  "application/vnd.google-apps.drawing": "드로잉",
  "application/pdf": "PDF",
};

function typeLabel(file: QuestFile) {
  return TYPE_LABELS[file.mimeType] ?? file.name.split(".").pop()?.toUpperCase() ?? "파일";
}

export default function Quests() {
  const role = useAppRole();
  const session = useSession();
  const navigate = useNavigate();
  const [quests, setQuests] = useState<QuestGroup[]>();
  const [error, setError] = useState<string>();
  const [opening, setOpening] = useState<string>();
  const [preview, setPreview] = useState<{ name: string; url: string; image: boolean }>();

  useEffect(() => {
    if (session === undefined) return;
    if (session === null) {
      navigate("/login", { replace: true });
      return;
    }
    getQuests(session.access_token)
      .then(setQuests)
      .catch((e) => setError(e instanceof ApiClientError ? e.message : "퀘스트 목록을 불러오지 못했습니다."));
  }, [session]);

  async function open(file: QuestFile) {
    if (!session || opening) return;
    setOpening(file.id);
    try {
      const blob = await getQuestFile(file.id, session.access_token);
      const url = URL.createObjectURL(blob);
      if (blob.type === "application/pdf" || blob.type.startsWith("image/")) {
        setPreview({ name: file.name, url, image: blob.type.startsWith("image/") });
      } else {
        const a = document.createElement("a");
        a.href = url;
        a.download = file.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      }
    } catch (e) {
      message.error(e instanceof ApiClientError ? e.message : "파일을 받지 못했습니다.");
    } finally {
      setOpening(undefined);
    }
  }

  function closePreview() {
    if (preview) URL.revokeObjectURL(preview.url);
    setPreview(undefined);
  }

  if (!quests && !error) return <LoadingScreen />;

  const cohorts = [...new Set((quests ?? []).map((g) => g.cohort))];

  return (
    <AppShell role={role} current="quest">
      <main>
        <PageHeader
          title="퀘스트"
          subtitle="기수별 서류·면접 퀘스트 원본입니다. 공식 드라이브에서 읽어 오며, 지원자 제출물과 채점 결과는 보이지 않습니다."
        />

        {error ? (
          <Alert type="error" showIcon message={error} />
        ) : cohorts.length === 0 ? (
          <Empty description="드라이브에서 찾은 퀘스트가 없습니다." style={{ marginTop: 48 }} />
        ) : (
          <Collapse
            defaultActiveKey={[String(cohorts[0])]}
            items={cohorts.map((cohort) => {
              const groups = quests!.filter((g) => g.cohort === cohort);
              return {
                key: String(cohort),
                label: `${cohort}기`,
                extra: <Typography.Text type="secondary">{groups.map((g) => `${g.kind} ${g.files.length}`).join(" · ")}</Typography.Text>,
                children: groups.map((g) => (
                  <section key={g.kind} style={{ marginBottom: 16 }}>
                    <Typography.Title level={5}>{g.kind} 퀘스트</Typography.Title>
                    <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                      {g.files.map((f) => (
                        <li key={f.id} style={{ display: "flex", gap: 12, alignItems: "baseline", padding: "4px 0", flexWrap: "wrap" }}>
                          <Typography.Link onClick={() => void open(f)} disabled={opening === f.id}>
                            {opening === f.id ? `${f.name} (받는 중…)` : f.name}
                          </Typography.Link>
                          {f.path && <Typography.Text type="secondary">{f.path}</Typography.Text>}
                          <Typography.Text type="secondary" style={{ marginLeft: "auto" }}>
                            {typeLabel(f)} · {f.modifiedTime.slice(0, 10)}
                          </Typography.Text>
                        </li>
                      ))}
                    </ul>
                  </section>
                )),
              };
            })}
          />
        )}

        <Modal open={!!preview} title={preview?.name} onCancel={closePreview} footer={null} width="min(1000px, 95vw)" destroyOnHidden>
          {preview &&
            (preview.image ? (
              <img src={preview.url} alt={preview.name} style={{ maxWidth: "100%" }} />
            ) : (
              <iframe src={preview.url} title={preview.name} style={{ width: "100%", height: "75vh", border: 0 }} />
            ))}
        </Modal>
      </main>
    </AppShell>
  );
}
