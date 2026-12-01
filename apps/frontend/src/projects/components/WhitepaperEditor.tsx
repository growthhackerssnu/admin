import { AppButton as Button } from "@/components/ui/app-button";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { CircleAlertIcon, Lock } from "lucide-react";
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
} from "@/components/ui/alert-dialog";
import type { Node } from "prosemirror-model";
import BlockEditor from "@/components/editor/BlockEditor";
import { getWhitepaperBody, saveWhitepaperBody, type WhitepaperBlock, type WhitepaperBody } from "../api";
import { features, fromDoc, isKept, makeGuard, schema, toDoc, type EditUnit } from "../lib/whitepaperDoc";
import { NotionBlocks } from "./NotionBlocks";
import "./WhitepaperEditor.css";

// 백서 본문을 읽기 화면 그대로 고치는 편집기(프로젝트 상세에서 [편집]을 누르면 lazy로 불러온다).
// 편집은 공통 블록 편집기(components/editor), Notion 블록 트리와의 변환은 lib/whitepaperDoc.ts가 한다.
// 하위 블록(목록 안 목록·토글 안 내용·열 안 내용)·이미지 설명·멘션·글자색까지 고칠 수 있고, 여기서 고칠 수 없는 블록
// (하위 페이지·DB, 임베드 등)은 읽기 화면처럼 그려지지만 잠겨 있다(마우스를 올리면 이유).
// 저장은 서버가 바뀐 블록만 Notion에 쓰고, 편집 중 Notion에서 바뀌었으면 거절한다.

const countKept = (units: EditUnit[]): number => units.reduce((n, u) => n + (isKept(u) ? 1 : countKept(u.children ?? [])), 0);

function findCalloutIcon(units: EditUnit[]): unknown {
  for (const u of units) {
    if (isKept(u)) continue;
    if (u.type === "callout" && u.icon && (u.icon.type === "emoji" || u.icon.type === "external")) return u.icon;
    const inner = findCalloutIcon(u.children ?? []);
    if (inner) return inner;
  }
  return null;
}

export default function WhitepaperEditor({
  notionPageId,
  userId,
  notionUrl,
  readView,
  onClose,
}: {
  notionPageId: string;
  userId: string;
  notionUrl?: string;
  /** 불러오는 동안 보여 줄 읽기 화면 */
  readView: ReactNode;
  onClose: (saved: boolean) => void;
}) {
  const [body, setBody] = useState<WhitepaperBody>();
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const docRef = useRef<Node>();

  useEffect(() => {
    let alive = true;
    getWhitepaperBody(notionPageId)
      .then((b) => alive && setBody(b))
      .catch((e) => alive && setError(e instanceof Error ? e.message : "백서를 불러오지 못했습니다."));
    return () => {
      alive = false;
    };
  }, [notionPageId]);

  const opened = useMemo(() => {
    if (!body) return null;
    const doc = toDoc(body.units);
    docRef.current = doc;
    return { doc, json: JSON.stringify(fromDoc(doc)), guard: makeGuard(body.units), icon: findCalloutIcon(body.units), kept: countKept(body.units) };
  }, [body]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function save() {
    if (!body || !opened || saving || !docRef.current) return;
    if (!dirty) return onClose(false);
    setSaving(true);
    try {
      await saveWhitepaperBody(notionPageId, userId, body.revision, fromDoc(docRef.current));
      toast.success("저장했어요. Notion 백서에도 반영됐습니다.");
      onClose(true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "저장하지 못했습니다.");
      setSaving(false);
    }
  }
  const saveRef = useRef(save);
  saveRef.current = save;

  function cancel() {
    if (!dirty) return onClose(false);
    setConfirmDiscard(true);
  }

  return (
    <div className="wp-editor">
      <div className="wp-bar" role="toolbar" aria-label="백서 편집">
        <span className="wp-bar-status">
          <span className="wp-bar-dot" aria-hidden />
          {body ? "편집 중" : "불러오는 중…"}
          <span className="wp-bar-hint">
            <kbd>/</kbd> 블록 메뉴 · <kbd>Tab</kbd> 들여쓰기 · 고친 블록만 Notion에 저장돼요
          </span>
        </span>
        <span className="wp-bar-actions">
          <Button size="small" onClick={cancel} disabled={saving}>
            취소
          </Button>
          <Button size="small" type="primary" onClick={() => void save()} loading={saving} disabled={!body}>
            저장
          </Button>
        </span>
      </div>
      <AlertDialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>고친 내용을 버릴까요?</AlertDialogTitle>
            <AlertDialogDescription>저장하지 않은 변경은 사라집니다.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>계속 편집</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => onClose(false)}>
              버리기
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {error && (
        <Alert variant="destructive" className="section-gap">
          <CircleAlertIcon />
          <AlertTitle>{error}</AlertTitle>
        </Alert>
      )}
      {!body && !error && <div className="wp-loading">{readView}</div>}
      {opened && opened.kept > 0 && (
        <p className="wp-note">
          <Lock size={12} aria-hidden />
          잠금 표시된 블록(하위 페이지·DB·임베드 등)은{" "}
          {notionUrl ? (
            <a href={notionUrl} target="_blank" rel="noreferrer">
              Notion 원본
            </a>
          ) : (
            "Notion 원본"
          )}
          에서 고쳐 주세요. 마우스를 올리면 이유가 보여요.
        </p>
      )}
      {opened && (
        <BlockEditor
          schema={schema}
          features={features}
          initialDoc={opened.doc}
          className="project-body notion-body section-gap wp-surface"
          ariaLabel="백서 본문"
          autoFocus
          calloutIcon={opened.icon}
          guard={opened.guard}
          renderKept={(node) => <NotionBlocks blocks={node.attrs.data as WhitepaperBlock[]} />}
          onChange={(doc) => {
            docRef.current = doc;
            setDirty(JSON.stringify(fromDoc(doc)) !== opened.json);
          }}
          onSave={() => void saveRef.current()}
        />
      )}
    </div>
  );
}

