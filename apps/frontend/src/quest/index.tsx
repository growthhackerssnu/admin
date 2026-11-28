import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Alert, Collapse, Drawer, Empty, Input, Segmented, Select, Spin, Tag, Typography, message } from "antd";
import { DownloadOutlined, SearchOutlined } from "@ant-design/icons";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import DOMPurify from "dompurify";
import { AppButton as Button } from "@/components/ui/app-button";
import { AppShell, useAppRole } from "@/components/ui/app-shell";
import { LoadingScreen } from "../lib/LoadingScreen";
import { useSession } from "../lib/useSession";
import {
  ApiClientError,
  getQuestContent,
  getQuestFile,
  getQuests,
  type QuestContent,
  type QuestFile,
  type QuestGroup,
  type QuestTrack,
  type QuestType,
} from "../hr/lib/api";
import { PageHeader } from "@/components/ui/page-header";
import "./quest.css";

// /hr/quests — HR 과거 퀘스트(리크루팅 과제) 보관함. 원본은 official 계정 드라이브에 있고,
// 운영 서버 서비스 계정(admin-backend-run)으로 읽어 온다. 지원자 제출물·채점 결과는 서버가
// 걸러서 보내지 않는다(apps/backend/src/hr/lib/quests.ts). 목록 캐시가 10분이라 드라이브
// 변경은 최대 10분 늦게 보인다.
//
// 트랙(DA/DS/공통)·기수로 거르고 유형별로 묶어 보여준다. 파일을 누르면 내려받지 않고 옆 창에서
// 바로 읽는다 — 서버가 문서는 마크다운(docx는 HTML), ipynb는 셀로 미리 바꿔 두고, PDF 등은 Storage 서명
// URL을 준다(apps/backend/src/hr/lib/questContent.ts). 목록에서 마우스를 올리면 미리 받아 둔다.

const TYPE_ORDER: QuestType[] = ["서류 문제", "면접 문제", "모범답안·풀이", "면접 대본", "채점 기준", "지원서 양식", "데이터·코드", "기타"];
// 처음에 접어 둘 유형(파일 수는 많고 먼저 찾을 일은 적다).
const FOLDED: QuestType[] = ["데이터·코드", "기타"];
const TRACK_COLOR: Record<QuestTrack, string> = { DA: "blue", DS: "green", 공통: "default" };

type Item = QuestFile & { cohort: number };

function formatLabel(file: QuestFile) {
  if (file.mimeType === "application/vnd.google-apps.document") return "문서";
  if (file.mimeType.startsWith("application/vnd.google-apps.")) return "PDF";
  return file.name.split(".").pop()?.toUpperCase() ?? "파일";
}

// react-markdown은 기본으로 data: 주소를 지운다. 문서에 박힌 그림(data:image/…)만 살린다.
function urlTransform(url: string) {
  return url.startsWith("data:image/") ? url : defaultUrlTransform(url);
}

function Markdown({ children }: { children: string }) {
  return (
    <div className="quest-markdown">
      <ReactMarkdown remarkPlugins={[remarkGfm]} urlTransform={urlTransform}>
        {children}
      </ReactMarkdown>
    </div>
  );
}

// docx를 서버가 바꾼 HTML. 링크·그림 정도만 있는 문서지만 DOMPurify로 스크립트·이벤트 속성을 걸러 그린다.
function SafeHtml({ html }: { html: string }) {
  const clean = useMemo(() => DOMPurify.sanitize(html), [html]);
  return <div className="quest-markdown" dangerouslySetInnerHTML={{ __html: clean }} />;
}

export default function Quests() {
  const role = useAppRole();
  const session = useSession();
  const navigate = useNavigate();
  const [quests, setQuests] = useState<QuestGroup[]>();
  const [error, setError] = useState<string>();
  const [track, setTrack] = useState<QuestTrack | "전체">("전체");
  const [cohort, setCohort] = useState<number | "all">("all");
  const [search, setSearch] = useState("");
  const [reading, setReading] = useState<Item>();
  const [content, setContent] = useState<QuestContent>();
  const [blobUrl, setBlobUrl] = useState<string>();
  const [downloading, setDownloading] = useState(false);
  // 한 번 받은 내용은 다시 열 때 바로 보이게 들고 있는다(마우스를 올릴 때 미리 받기도 한다).
  const contents = useRef(new Map<string, Promise<QuestContent>>());
  // 받는 사이 다른 파일을 누르면 늦게 온 앞 파일 내용을 버린다.
  const openId = useRef<string>();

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

  const items = useMemo<Item[]>(() => (quests ?? []).flatMap((g) => g.files.map((f) => ({ ...f, cohort: g.cohort }))), [quests]);
  const cohorts = useMemo(() => [...new Set(items.map((i) => i.cohort))].sort((a, b) => b - a), [items]);

  const inCohort = items.filter((i) => cohort === "all" || i.cohort === cohort);
  const query = search.trim().toLowerCase();
  const visible = inCohort.filter(
    (i) => (track === "전체" || i.track === track) && (!query || `${i.title} ${i.name} ${i.path}`.toLowerCase().includes(query)),
  );
  const sections = TYPE_ORDER.map((type) => ({
    type,
    items: visible
      .filter((i) => i.type === type)
      .sort((a, b) => b.cohort - a.cohort || a.track.localeCompare(b.track) || a.title.localeCompare(b.title, "ko")),
  })).filter((s) => s.items.length > 0);
  const trackCount = (t: QuestTrack | "전체") => inCohort.filter((i) => t === "전체" || i.track === t).length;

  function load(file: QuestFile): Promise<QuestContent> {
    let p = contents.current.get(file.id);
    if (!p && session) {
      p = getQuestContent(file.id, session.access_token);
      contents.current.set(file.id, p);
      p.catch(() => contents.current.delete(file.id)); // 실패는 기억하지 않는다
    }
    return p ?? Promise.reject(new Error("no session"));
  }

  async function open(item: Item) {
    closeReader();
    setReading(item);
    openId.current = item.id;
    try {
      const c = await load(item);
      if (openId.current !== item.id) return;
      setContent(c);
      // 서명 URL이 없으면(Storage 미설정·복사 실패) 예전처럼 서버 프록시로 받아 띄운다.
      if ((c.format === "pdf" || c.format === "image") && !c.url && session) {
        const blob = await getQuestFile(item.id, session.access_token);
        if (openId.current === item.id) setBlobUrl(URL.createObjectURL(blob));
      }
    } catch (e) {
      message.error(e instanceof ApiClientError ? e.message : "파일을 열지 못했습니다.");
      setReading(undefined);
    }
  }

  function closeReader() {
    openId.current = undefined;
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    setBlobUrl(undefined);
    setContent(undefined);
    setReading(undefined);
  }

  // 원본 받기. 서명 URL이 있으면 바로, 없으면 프록시로(구글 문서는 PDF로) 받는다.
  async function download(item: QuestFile) {
    if (content && "url" in content && content.url && content.format === "download") {
      window.location.href = content.url;
      return;
    }
    if (!session) return;
    setDownloading(true);
    try {
      const blob = await getQuestFile(item.id, session.access_token);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = blob.type === "application/pdf" && !item.name.endsWith(".pdf") ? `${item.name}.pdf` : item.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      message.error(e instanceof ApiClientError ? e.message : "파일을 받지 못했습니다.");
    } finally {
      setDownloading(false);
    }
  }

  if (!quests && !error) return <LoadingScreen />;

  const viewUrl = content && "url" in content ? (content.url ?? blobUrl) : undefined;

  return (
    <AppShell role={role} current="quest">
      <main className="quest-page">
        <PageHeader
          title="퀘스트"
          subtitle="기수별 서류·면접 퀘스트입니다. 공식 드라이브에서 읽어 오며, 지원자 제출물과 채점 결과는 보이지 않습니다. 누르면 바로 읽을 수 있어요."
        />

        {error ? (
          <Alert type="error" showIcon message={error} />
        ) : items.length === 0 ? (
          <Empty description="드라이브에서 찾은 퀘스트가 없습니다." style={{ marginTop: 48 }} />
        ) : (
          <>
            <div className="quest-toolbar">
              <Segmented
                size="large"
                value={track}
                onChange={(v) => setTrack(v as QuestTrack | "전체")}
                options={(["전체", "DA", "DS", "공통"] as const).map((t) => ({ value: t, label: `${t} ${trackCount(t)}` }))}
              />
              <Select
                size="large"
                value={cohort}
                onChange={setCohort}
                style={{ width: 120 }}
                options={[{ value: "all" as const, label: "전체 기수" }, ...cohorts.map((c) => ({ value: c, label: `${c}기` }))]}
              />
              <Input
                size="large"
                className="quest-search"
                placeholder="제목·경로 검색"
                prefix={<SearchOutlined />}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                allowClear
              />
            </div>

            {sections.length === 0 ? (
              <Empty description="조건에 맞는 퀘스트가 없습니다." style={{ marginTop: 48 }} />
            ) : (
              <Collapse
                ghost
                className="quest-sections"
                defaultActiveKey={TYPE_ORDER.filter((t) => !FOLDED.includes(t))}
                items={sections.map((s) => ({
                  key: s.type,
                  label: (
                    <span className="quest-section-title">
                      {s.type} <span className="quest-section-count">{s.items.length}</span>
                    </span>
                  ),
                  children: (
                    <ul className="quest-list">
                      {s.items.map((item) => (
                        <li key={item.id}>
                          <button
                            type="button"
                            className={`quest-row${reading?.id === item.id ? " is-active" : ""}`}
                            onClick={() => void open(item)}
                            onMouseEnter={() => void load(item).catch(() => undefined)}
                            onFocus={() => void load(item).catch(() => undefined)}
                          >
                            <span className="quest-row-main">
                              <span className="quest-row-title">{item.title}</span>
                              {item.path && <span className="quest-row-path">{item.path}</span>}
                            </span>
                            <span className="quest-row-meta">
                              <Tag color={TRACK_COLOR[item.track]} bordered={false}>
                                {item.track}
                              </Tag>
                              <Tag bordered={false}>{item.cohort}기</Tag>
                              <span className="quest-row-format">{formatLabel(item)}</span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ),
                }))}
              />
            )}
          </>
        )}

        <Drawer
          open={!!reading}
          onClose={closeReader}
          width="min(960px, 100vw)"
          title={
            reading && (
              <span className="quest-reader-title">
                {reading.title}
                <Tag color={TRACK_COLOR[reading.track]} bordered={false}>
                  {reading.track}
                </Tag>
                <Tag bordered={false}>{reading.cohort}기</Tag>
              </span>
            )
          }
          extra={
            reading && (
              <Button icon={<DownloadOutlined />} loading={downloading} onClick={() => void download(reading)}>
                원본 받기
              </Button>
            )
          }
          destroyOnHidden
        >
          {reading && (
            <>
              <Typography.Paragraph type="secondary" className="quest-reader-source">
                {[reading.path, reading.name].filter(Boolean).join(" / ")} · {reading.modifiedTime.slice(0, 10)} 수정
              </Typography.Paragraph>
              {!content ? (
                <div className="quest-reader-loading">
                  <Spin />
                </div>
              ) : content.format === "markdown" ? (
                <Markdown>{content.markdown}</Markdown>
              ) : content.format === "html" ? (
                <SafeHtml html={content.html} />
              ) : content.format === "notebook" ? (
                <div className="quest-notebook">
                  {content.cells.map((cell, i) =>
                    cell.kind === "markdown" ? (
                      <Markdown key={i}>{cell.source}</Markdown>
                    ) : (
                      <div key={i} className="quest-cell">
                        <pre className="quest-cell-code">{cell.source}</pre>
                        {cell.output && <pre className="quest-cell-output">{cell.output}</pre>}
                      </div>
                    ),
                  )}
                </div>
              ) : content.format === "download" ? (
                <Empty description="앱에서 미리 볼 수 없는 형식입니다(hwp·zip 등)." image={Empty.PRESENTED_IMAGE_SIMPLE}>
                  <Button type="primary" icon={<DownloadOutlined />} loading={downloading} onClick={() => void download(reading)}>
                    내려받기
                  </Button>
                </Empty>
              ) : !viewUrl ? (
                <div className="quest-reader-loading">
                  <Spin />
                </div>
              ) : content.format === "image" ? (
                <img src={viewUrl} alt={reading.title} style={{ maxWidth: "100%" }} />
              ) : (
                <iframe src={viewUrl} title={reading.title} className="quest-reader-pdf" />
              )}
            </>
          )}
        </Drawer>
      </main>
    </AppShell>
  );
}
