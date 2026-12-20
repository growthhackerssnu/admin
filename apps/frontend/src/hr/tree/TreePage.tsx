import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { ChevronLeftIcon } from "lucide-react";
import { AppShell } from "@/components/ui/app-shell";
import { NoAccess } from "@/components/ui/no-access";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/confirmation-dialog";
import { LoadingScreen } from "../../lib/LoadingScreen";
import { useSession } from "../../lib/useSession";
import {
  addTreeDecoration,
  addTreeLetter,
  ApiClientError,
  deleteTreeDecoration,
  deleteTreeLetter,
  getMe,
  getTree,
  openTreeLetter,
  updateTreeLetter,
  type Me,
  type Tree,
  type TreeLetter,
  type TreePaper,
  type TreeWrap,
} from "../lib/api";
import { CLASSICS, ClassicArt, EMOJIS_19, EMOJIS_20, emojiSrc, Paper, PAPERS, TreeScene, WrapArt } from "./treeArt";
import { treeTitle } from "./treeTitle";
import "./tree.css";

// 트리 꾸미기(/hr/people/:notionPageId/tree). 19·20기·마스터만 열고, 19기와 20기는 서로의 트리에도 편지를 단다(서버도 막는다, hr/lib/trees.ts).
// 편지는 편지봉투·선물상자 모양으로 트리에 달리고, 이모지·크리스마스 장식은 편지 없이 붙이는 스티커다.
// 편지 내용은 쓴 사람·마스터·받는 사람만 읽는다. 받는 사람은 트리가 열리기(19기 트리 1월 16일, 20기 트리 1월 8일 18시, KST) 전엔
// 하루에 한 통씩, 누가 썼는지 모른 채 연다. 그때는 서버가 주는 revealAt으로 적는다.

type Draft = { wrap: TreeWrap; paper: TreePaper; body: string; signature: string };
type Placing = { type: "letter"; draft: Draft } | { type: "sticker"; kind: "emoji" | "classic"; key: string };

/** "1월 16일 18시"(KST). */
function revealText(iso: string) {
  const d = new Date(new Date(iso).getTime() + 9 * 3600_000);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${d.getUTCHours()}시`;
}

const errorText = (e: unknown, fallback: string) => (e instanceof ApiClientError ? e.message : fallback);

export function TreePage() {
  const { notionPageId = "" } = useParams<{ notionPageId: string }>();
  const session = useSession();
  const navigate = useNavigate();
  const [me, setMe] = useState<Me>();
  const [tree, setTree] = useState<Tree>();
  const [error, setError] = useState<string>();
  const [placing, setPlacing] = useState<Placing | null>(null);
  const [composer, setComposer] = useState<{ editing?: TreeLetter } | null>(null);
  const [picker, setPicker] = useState(false);
  const [reading, setReading] = useState<TreeLetter | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<TreeLetter | null>(null);
  const [confirmOpen, setConfirmOpen] = useState<TreeLetter | null>(null);
  const sceneRef = useRef<HTMLDivElement>(null);
  const token = session?.access_token ?? "";

  const reload = useCallback(async () => {
    if (!token) return;
    setTree(await getTree(notionPageId, token));
  }, [notionPageId, token]);

  useEffect(() => {
    if (session === undefined) return;
    if (session === null) {
      navigate("/login", { replace: true });
      return;
    }
    (async () => {
      try {
        const meResult = await getMe(session.access_token, session.user.id);
        setMe(meResult);
        if (meResult.treeAccess) setTree(await getTree(notionPageId, session.access_token));
      } catch (e) {
        setError(errorText(e, "트리를 불러오지 못했어요."));
      }
    })();
  }, [session, notionPageId]);

  if (error) {
    return (
      <AppShell role={me?.role ?? "alumni"} current="hr">
        <main className="tree-page tree-page--message">
          <p>{error}</p>
        </main>
      </AppShell>
    );
  }
  if (!me) return <LoadingScreen />;
  if (!me.treeAccess) {
    return (
      <AppShell role={me.role} current="hr">
        <NoAccess what="트리 꾸미기" audience="19·20기" />
      </AppShell>
    );
  }
  if (!tree) return <LoadingScreen />;

  const isOwner = me.notionPageId?.replace(/-/g, "") === tree.owner.notionPageId.replace(/-/g, "");

  async function place(event: MouseEvent<HTMLDivElement>) {
    if (!placing || busy || !sceneRef.current) return;
    const box = sceneRef.current.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    const y = Math.min(1, Math.max(0, (event.clientY - box.top) / box.height));
    setBusy(true);
    try {
      if (placing.type === "letter") {
        const { id } = await addTreeLetter(notionPageId, { ...placing.draft, x, y }, token);
        toast.success(isOwner ? "편지를 달았어요." : `${tree!.owner.name}님 트리에 편지를 달았어요.`, {
          action: { label: "삭제", onClick: () => void removeLetter(id) },
        });
      } else {
        await addTreeDecoration(notionPageId, { kind: placing.kind, key: placing.key, x, y }, token);
      }
      setPlacing(null);
      await reload();
    } catch (e) {
      toast.error(errorText(e, "달지 못했어요."));
    } finally {
      setBusy(false);
    }
  }

  function openLetter(letter: TreeLetter) {
    if (placing) return;
    if (letter.readable) setReading(letter);
    else if (!isOwner) toast(`${tree!.owner.name}님만 읽을 수 있어요.`);
    else if (tree!.canOpenToday) setConfirmOpen(letter);
    else toast("오늘은 이미 한 통을 열었어요. 내일 또 열 수 있어요.");
  }

  // 받는 사람이 오늘의 한 통을 연다. 연 뒤 다시 불러와 그 편지를 펼친다.
  async function unseal(letter: TreeLetter) {
    try {
      await openTreeLetter(notionPageId, letter.id, token);
      const next = await getTree(notionPageId, token);
      setTree(next);
      const opened = next.letters.find((l) => l.id === letter.id);
      if (opened?.readable) setReading(opened);
    } catch (e) {
      toast.error(errorText(e, "편지를 열지 못했어요."));
    }
  }

  function tapSticker(id: string, mine: boolean) {
    if (placing || !mine) return;
    toast("붙인 스티커를 뗄까요?", {
      action: {
        label: "떼기",
        onClick: () => deleteTreeDecoration(notionPageId, id, token).then(reload, (e) => toast.error(errorText(e, "떼지 못했어요."))),
      },
    });
  }

  async function saveEdit(letter: TreeLetter, draft: Draft) {
    try {
      await updateTreeLetter(notionPageId, letter.id, draft, token);
      setComposer(null);
      setReading(null);
      await reload();
      toast.success("편지를 고쳤어요.");
    } catch (e) {
      toast.error(errorText(e, "고치지 못했어요."));
    }
  }

  async function removeLetter(id: string) {
    try {
      await deleteTreeLetter(notionPageId, id, token);
      setReading(null);
      await reload();
      toast.success("편지를 삭제했어요.");
    } catch (e) {
      toast.error(errorText(e, "삭제하지 못했어요."));
    }
  }

  const count = tree.letters.length;
  return (
    <AppShell role={me.role} current="hr">
      <main className="tree-page">
        <Link
          to={`/hr/people/${tree.owner.notionPageId}`}
          className="tree-scene__back"
          aria-label={`${tree.owner.name} 프로필로 돌아가기`}
        >
          <ChevronLeftIcon size={20} aria-hidden />
          뒤로가기
        </Link>
        <div
          ref={sceneRef}
          className={`tree-scene${placing ? " tree-scene--placing" : ""}`}
          onClick={place}
          role={placing ? "button" : undefined}
          aria-label={placing ? "트리에서 달 자리 고르기" : undefined}
        >
          <TreeScene />
          <header className="tree-scene__head">
            <Link to={`/hr/people/${tree.owner.notionPageId}`} className="tree-scene__name">
              {treeTitle(tree.owner.name)}
            </Link>
            <p>
              {!count
                ? tree.revealed ? "편지 0통" : "첫 편지를 달아 주세요"
                : !isOwner
                  ? `편지 ${count}통`
                  : tree.revealed
                    ? `편지 ${count}통이 열렸어요`
                    : tree.canOpenToday
                      ? `편지 ${count}통, 오늘 한 통 열 수 있어요`
                      : `편지 ${count}통, 내일 또 한 통 열려요`}
            </p>
          </header>

          {tree.decorations.map((d) => (
            <button
              key={d.id}
              type="button"
              className="tree-item tree-item--sticker"
              style={{ left: `${d.x * 100}%`, top: `${d.y * 100}%` }}
              onClick={(e) => {
                e.stopPropagation();
                tapSticker(d.id, d.mine);
              }}
              aria-label={d.mine ? "내가 붙인 스티커" : "스티커"}
            >
              {d.kind === "emoji" ? <img src={emojiSrc(d.key)} alt="" className="tree-emoji" /> : <ClassicArt k={d.key} size={38} />}
            </button>
          ))}
          {tree.letters.map((l, i) => (
            <button
              key={l.id}
              type="button"
              className={`tree-item tree-item--letter${l.readable ? " tree-item--readable" : ""}`}
              style={{ left: `${l.x * 100}%`, top: `${l.y * 100}%`, animationDelay: `${(i * 0.37) % 2}s` }}
              onClick={(e) => {
                e.stopPropagation();
                openLetter(l);
              }}
              aria-label={l.readable ? (l.author ? `${l.author}의 편지 읽기` : "편지 읽기") : "닫힌 편지"}
            >
              <span className="tree-item__string" aria-hidden="true" />
              <WrapArt wrap={l.wrap} seed={l.id} />
            </button>
          ))}

          {placing && (
            <div className="tree-scene__hint" onClick={(e) => e.stopPropagation()}>
              <span>트리에서 달 자리를 눌러요</span>
              <button type="button" onClick={() => setPlacing(null)}>
                그만두기
              </button>
            </div>
          )}

          {!placing && !tree.revealed && (
            <div className="tree-scene__actions" onClick={(e) => e.stopPropagation()}>
              <button type="button" className="tree-btn tree-btn--primary" onClick={() => setComposer({})}>
                편지 쓰기
              </button>
              <button type="button" className="tree-btn" onClick={() => setPicker(true)}>
                스티커 붙이기
              </button>
            </div>
          )}
        </div>
      </main>

      {composer && (
        <Composer
          editing={composer.editing}
          ownerName={tree.owner.name}
          myName={me.name ?? ""}
          onClose={() => setComposer(null)}
          onDone={(draft) => {
            if (composer.editing) return void saveEdit(composer.editing, draft);
            setComposer(null);
            setPlacing({ type: "letter", draft });
          }}
        />
      )}

      <StickerPicker
        open={picker}
        cohort={tree.owner.cohort}
        onClose={() => setPicker(false)}
        onPick={(kind, key) => {
          setPicker(false);
          setPlacing({ type: "sticker", kind, key });
        }}
      />

      <Dialog open={reading !== null} onOpenChange={(open) => !open && setReading(null)}>
        <DialogContent className="tree-dialog sm:max-w-[420px]">
          <DialogTitle className="sr-only">편지</DialogTitle>
          {reading?.paper && (
            <>
              <Paper paper={reading.paper} className="tree-paper--large">
                <p className="tree-pen tree-paper__body">{reading.body}</p>
                {reading.signature && <p className="tree-pen tree-paper__sign">{reading.signature}</p>}
              </Paper>
              {/* 실제 쓴 사람: 마스터에겐 늘, 받는 사람에겐 트리가 열린 뒤. 서명과 같으면 다시 적지 않는다. */}
              {reading.author && reading.author !== reading.signature && !reading.mine && (
                <p className="tree-dialog__author">쓴 사람 {reading.author}</p>
              )}
              {reading.mine && (
                <div className="tree-dialog__row">
                  {!tree.revealed && (
                    <button type="button" className="tree-text-btn" onClick={() => setComposer({ editing: reading })}>
                      고치기
                    </button>
                  )}
                  <button type="button" className="tree-text-btn tree-text-btn--danger" onClick={() => setConfirmDelete(reading)}>
                    삭제
                  </button>
                </div>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={confirmOpen !== null}
        onOpenChange={(open) => !open && setConfirmOpen(null)}
        title="오늘의 편지를 열까요?"
        description={`${revealText(tree.revealAt)}까지는 하루에 한 통만 열 수 있어요. 누가 썼는지는 그때 함께 보여요.`}
        okText="열기"
        onConfirm={() => confirmOpen && unseal(confirmOpen)}
      />
      <ConfirmDialog
        open={confirmDelete !== null}
        onOpenChange={(open) => !open && setConfirmDelete(null)}
        title="편지를 삭제할까요?"
        description="트리에서 사라지고 되돌릴 수 없어요."
        okText="삭제"
        danger
        onConfirm={() => confirmDelete && removeLetter(confirmDelete.id)}
      />
    </AppShell>
  );
}

/** 편지 쓰기: 편지지 고르기 → 그 종이 위에 쓰기 → 편지봉투·선물상자 고르기. */
function Composer({
  editing,
  ownerName,
  myName,
  onClose,
  onDone,
}: {
  editing?: TreeLetter;
  ownerName: string;
  myName: string;
  onClose: () => void;
  onDone: (draft: Draft) => void;
}) {
  const [draft, setDraft] = useState<Draft>({
    wrap: editing?.wrap ?? "envelope",
    paper: editing?.paper ?? "snowman",
    body: editing?.body ?? "",
    // 서명은 쓴 사람이 고친다. 새 편지는 내 이름으로 채워 두고, 지우면 서명 없이 단다.
    signature: editing ? (editing.signature ?? "") : myName,
  });
  const ready = draft.body.trim().length > 0;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="tree-dialog w-full sm:max-w-[460px]">
        <DialogTitle className="tree-dialog__title">{ownerName}님에게 편지</DialogTitle>
        <div className="tree-papers" role="radiogroup" aria-label="편지지">
          {PAPERS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={draft.paper === p.id}
              className={`tree-papers__chip tree-paper--${p.id}-chip${draft.paper === p.id ? " is-on" : ""}`}
              onClick={() => setDraft({ ...draft, paper: p.id })}
            >
              <span className={`tree-papers__swatch tree-swatch--${p.id}`} aria-hidden="true" />
              {p.label}
            </button>
          ))}
        </div>
        <Paper paper={draft.paper} className="tree-paper--large tree-paper--compose">
          <textarea
            className="tree-pen tree-paper__input"
            value={draft.body}
            maxLength={1000}
            autoFocus
            placeholder="하고 싶은 말을 적어요"
            aria-label="편지 내용"
            onChange={(e) => setDraft({ ...draft, body: e.target.value })}
          />
          <input
            className="tree-pen tree-paper__sign tree-paper__sign-input"
            value={draft.signature}
            maxLength={30}
            placeholder="서명"
            aria-label="서명"
            onChange={(e) => setDraft({ ...draft, signature: e.target.value })}
          />
        </Paper>
        <div className="tree-wraps" role="radiogroup" aria-label="트리에 달 모양">
          {(["envelope", "gift"] as const).map((w) => (
            <button
              key={w}
              type="button"
              role="radio"
              aria-checked={draft.wrap === w}
              className={`tree-wraps__opt${draft.wrap === w ? " is-on" : ""}`}
              onClick={() => setDraft({ ...draft, wrap: w })}
            >
              <WrapArt wrap={w} seed={editing?.id ?? "new-letter"} size={34} />
              {w === "envelope" ? "편지봉투" : "선물상자"}
            </button>
          ))}
        </div>
        <button type="button" className="tree-btn tree-btn--primary tree-btn--block" disabled={!ready} onClick={() => onDone(draft)}>
          {editing ? "고친 편지 저장" : "트리에 달 자리 고르기"}
        </button>
      </DialogContent>
    </Dialog>
  );
}

/** 스티커 고르기: 우리 이모지(슬랙 커스텀 이모지) / 크리스마스 장식. */
function StickerPicker({
  open,
  cohort,
  onClose,
  onPick,
}: {
  open: boolean;
  /** 트리 주인의 기수. 그 기수 이모지 탭이 먼저 열린다. */
  cohort: number;
  onClose: () => void;
  onPick: (kind: "emoji" | "classic", key: string) => void;
}) {
  const own = cohort === 20 ? "20" : "19";
  const [tab, setTab] = useState<"19" | "20" | "classic">(own);
  const tabs = [
    { id: "19", label: "19기" },
    { id: "20", label: "20기" },
    { id: "classic", label: "크리스마스 장식" },
  ] as const;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="tree-dialog sm:max-w-[440px]">
        <DialogTitle className="sr-only">스티커 고르기</DialogTitle>
        <div className="tree-tabs" role="tablist">
          {tabs.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? "is-on" : ""} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="tree-stickers">
          {tab !== "classic"
            ? (tab === "20" ? EMOJIS_20 : EMOJIS_19).map((e) => (
                <button key={e.key} type="button" className="tree-stickers__item" title={e.label} aria-label={e.label} onClick={() => onPick("emoji", e.key)}>
                  <img src={emojiSrc(e.key)} alt="" className="tree-emoji" />
                </button>
              ))
            : CLASSICS.map((c) => (
                <button key={c.key} type="button" className="tree-stickers__item" title={c.label} aria-label={c.label} onClick={() => onPick("classic", c.key)}>
                  <ClassicArt k={c.key} size={44} />
                </button>
              ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
