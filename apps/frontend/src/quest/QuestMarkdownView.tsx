import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CopyIcon, InfoIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { AppButton as Button } from "@/components/ui/app-button";
import { ApiClientError, getQuestDraft, getQuestMarkdown, type QuestMarkdown } from "../hr/lib/api";
import type { QuestItem } from "./drafts";

// 이전 기수 퀘스트를 마크다운으로 보여 준다(읽기 화면의 "마크다운" 보기, 편집 화면의 "이전 기수 참고").
// 드라이브 파일은 서버가 바꾼다(apps/backend/src/hr/lib/questMarkdown.ts — PDF는 글자 크기로 제목·목록을 어림).
// 앱에서 쓴 퀘스트는 본문이 이미 마크다운이라 그대로 쓰고, 그림만 [이미지]로 바꾼다(서버와 같게).
// raw HTML은 그리지 않는다(react-markdown 기본).

const CONVERT_FAILED = "변환하지 못했습니다 — 원본을 보세요";
// 한 번 받은 것은 이 탭에서 다시 받지 않는다. 실패는 기억하지 않는다.
const cache = new Map<string, Promise<QuestMarkdown>>();

function load(item: QuestItem, token: string): Promise<QuestMarkdown> {
  let p = cache.get(item.id);
  if (!p) {
    p = item.draft
      ? getQuestDraft(item.draft.id, token).then((d) => ({ markdown: d.body.replace(/!\[[^\]\n]*\]\([^)\n]*\)/g, "[이미지]") }))
      : getQuestMarkdown(item.id, token);
    cache.set(item.id, p);
    p.catch(() => cache.delete(item.id));
  }
  return p;
}

type Props = { item: QuestItem; token: string; onShowOriginal?: () => void };

export function QuestMarkdownView({ item, token, onShowOriginal }: Props) {
  const [result, setResult] = useState<QuestMarkdown>();

  useEffect(() => {
    let alive = true;
    setResult(undefined);
    load(item, token)
      .then((r) => alive && setResult(r))
      .catch((e: unknown) => alive && setResult({ markdown: null, message: e instanceof ApiClientError ? e.message : CONVERT_FAILED }));
    return () => {
      alive = false;
    };
  }, [item.id, token]);

  if (!result) {
    return (
      <div className="quest-reader-loading">
        <span role="status" className="inline-flex flex-col items-center gap-2 text-muted-foreground">
          <Spinner className="size-6" />
          마크다운으로 바꾸는 중…
        </span>
      </div>
    );
  }
  if (result.markdown === null) {
    return (
      <Alert>
        <InfoIcon />
        <AlertTitle>{result.message}</AlertTitle>
        {onShowOriginal && (
          <AlertDescription>
            <Button size="small" onClick={onShowOriginal}>
              원본 보기
            </Button>
          </AlertDescription>
        )}
      </Alert>
    );
  }
  const markdown = result.markdown;
  return (
    <div className="quest-md-view">
      <div className="quest-md-toolbar">
        <Button
          size="small"
          icon={<CopyIcon size="1em" />}
          onClick={() =>
            void navigator.clipboard.writeText(markdown).then(
              () => toast.success("마크다운을 복사했습니다."),
              () => toast.error("복사하지 못했습니다."),
            )
          }
        >
          마크다운 복사
        </Button>
      </div>
      <div className="quest-markdown">
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noreferrer" /> }}>
          {markdown || "_내용이 없습니다._"}
        </ReactMarkdown>
      </div>
    </div>
  );
}
