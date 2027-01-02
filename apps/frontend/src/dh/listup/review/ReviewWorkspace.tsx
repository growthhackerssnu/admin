import { useDhParams } from "@/dh/dhRoutes";
import { Button } from "@/components/ui/button";
import { useConfirmation } from "@/components/ui/confirmation-dialog";
import "@/design-system/globals.css";
import "@/design-system/workspace.css";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  currentActor,
  type Candidate,
  type CandidateCommand,
  SavedReviewRefreshError,
  ReviewActionError,
  type ReviewData,
  type ReviewRepository,
} from "./contracts";
import { CollectionPage } from "./CollectionPage";
import { previewRepository } from "./previewRepository";
import { MessageTemplatesContext, useMessageTemplateList } from "./MessageTemplateChoice";
import { UnifiedReviewLoading, UnifiedReviewPanel } from "./UnifiedReviewPanel";
import { HistoryWorkspace, createHistoryMemory } from "./HistoryWorkspace";
import { PreviewHistoryRepository, unavailableHistoryRepository } from "./historyRepository";
import type { HistoryTab } from "./historyNavigation";
import type { HistoryRepository } from "./historyContracts";
import "./history-workspace.css";
import { companyListKind } from "../../sales/salesRoutes";

export default function ReviewWorkspace({
  repository = previewRepository,
  historyMode = "unavailable",
  liveHistoryRepository,
}: {
  repository?: ReviewRepository;
  historyMode?: "mock" | "unavailable";
  liveHistoryRepository?: HistoryRepository;
}) {
  const [params, setParams] = useDhParams();
  const { confirm, dialog } = useConfirmation();
  const [data, setData] = useState<ReviewData>();
  const actor = data?.actor ?? currentActor;
  const historyMemory = useRef(createHistoryMemory());
  const historyRole = params.get("historyRole");
  const historyRepository = useMemo(() => repository.mode === "preview"
    ? new PreviewHistoryRepository(actor, historyRole !== "member")
    : liveHistoryRepository ?? (historyMode === "mock"
      ? new PreviewHistoryRepository(actor, data?.canManageOps === true, "mock")
      : unavailableHistoryRepository),
    [repository.mode, historyMode, liveHistoryRepository, actor.id, actor.name, data?.canManageOps, historyRole]);
  const messageTemplates = useMessageTemplateList(repository.messageTemplates);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [refreshFailure, setRefreshFailure] = useState<SavedReviewRefreshError | null>(null);
  const actionPending = pending || Boolean(refreshFailure);
  const busy = useRef(false);
  const reviewDirty = useRef(false);
  const trackDirty = useCallback((dirty: boolean) => {
    reviewDirty.current = dirty;
  }, []);
  const active = useRef(true);
  const operation = useRef<{ signature: string; key: string }>();
  // 수주 관리 파이프라인의 기업 목록(view=sales-pipeline&lens=companies)은 예전 기업 관리 목록이다.
  // projects=with(프로젝트 있음)는 예전 재수주 목록(collaboration-history)을 쓴다.
  const view = params.get("view") ?? "review";
  const tab = companyListKind(params) ?? view;
  const message = data?.candidates.find(
    (item) => item.id === params.get("message"),
  );
  const detailId = params.get("message") ?? params.get("candidate");
  useEffect(() => {
    if (!repository.loadCandidate || !detailId || detailId === "none" || !data) return;
    let cancelled = false;
    void repository.loadCandidate(detailId).then((candidate) => {
      if (cancelled || !active.current) return;
      setData((previous) => previous ? {
        ...previous,
        candidates: previous.candidates.map((item) => item.id === candidate.id ? candidate : item),
      } : previous);
    }).catch((failure) => {
      if (!cancelled && active.current)
        setError(failure instanceof Error ? failure.message : "기업 상세를 불러오지 못했어요.");
    });
    return () => { cancelled = true; };
  }, [repository, detailId, data?.actor?.id]);
  const firstLoad = useRef(true);
  const load = useCallback(async () => {
    try {
      if (firstLoad.current && repository.loadFirst) {
        const first = await repository.loadFirst();
        firstLoad.current = false;
        // 주소가 가리키는 기업이 내 담당 목록에 없으면 전체 목록이 올 때까지 기다린다.
        // 먼저 그리면 다른 기업이 열렸다가 도중에 바뀐다.
        const opened = new URLSearchParams(window.location.search);
        const openedId = opened.get("message") ?? opened.get("candidate");
        if (active.current) {
          setData(first);
          setError("");
          if (!openedId || openedId === "none" || first.candidates.some((item) => item.id === openedId))
            setLoading(false);
        }
      }
      const value = await repository.load();
      if (active.current) {
        setData(value);
        setError("");
      }
    } catch (error) {
      if (active.current)
        setError(
          error instanceof Error
            ? error.message
            : "자료를 불러오지 못했어요.",
        );
    } finally {
      if (active.current) setLoading(false);
    }
  }, [repository]);
  useEffect(() => {
    active.current = true;
    void load();
    const changed = () => {
      if (!busy.current) void load();
    };
    window.addEventListener("storage", changed);
    return () => {
      active.current = false;
      window.removeEventListener("storage", changed);
    };
  }, [load]);
  const navigate = async (patch: Record<string, string | null>) => {
    if (
      reviewDirty.current &&
      !await confirm("저장하지 않은 입력을 버리고 이동할까요?", "저장하지 않은 입력", "버리고 이동")
    )
      return false;
    reviewDirty.current = false;
    const next = new URLSearchParams(params);
    Object.entries(patch).forEach(([key, value]) =>
      value === null ? next.delete(key) : next.set(key, value),
    );
    setParams(next);
    setError("");
    return true;
  };
  const perform = async (
    signature: string,
    action: (key: string) => Promise<ReviewData>,
  ): Promise<boolean> => {
    if (busy.current || refreshFailure) return false;
    busy.current = true;
    setPending(true);
    setError("");
    if (operation.current?.signature !== signature)
      operation.current = { signature, key: crypto.randomUUID() };
    try {
      const next = await action(operation.current.key);
      if (active.current) setData(next);
      operation.current = undefined;
      return true;
    } catch (error) {
      if (error instanceof SavedReviewRefreshError) {
        operation.current = undefined;
        if (active.current) {
          setData(error.data);
          setRefreshFailure(error);
        }
        return true;
      }
      if (error instanceof ReviewActionError && active.current) setData(error.data);
      if (active.current)
        setError(
          error instanceof Error
            ? error.message
            : "저장하지 못했어요. 입력은 유지돼요.",
        );
      return false;
    } finally {
      busy.current = false;
      if (active.current) setPending(false);
    }
  };
  const reloadAfterSave = async () => {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    try {
      let next = await repository.load();
      if (repository.loadCandidate && detailId && detailId !== "none") {
        const candidate = await repository.loadCandidate(detailId);
        next = { ...next, candidates: next.candidates.map((item) => item.id === candidate.id ? candidate : item) };
      }
      if (active.current) {
        setData(next);
        setRefreshFailure(null);
        setError("");
      }
    } catch {
      // Keep the successful write distinct from a failed read, and keep actions locked.
    } finally {
      busy.current = false;
      if (active.current) setPending(false);
    }
  };
  const change = (candidate: Candidate, command: CandidateCommand) => {
    if (tab === "review" && !params.get("message")) {
      const nextParams = new URLSearchParams(params);
      nextParams.set("candidate", candidate.id);
      setParams(nextParams, { replace: true });
    }
    return perform(
      JSON.stringify({ id: candidate.id, version: candidate.version, command }),
      (key) =>
        repository.execute(candidate.id, candidate.version, command, key),
    );
  };
  const retryRound = async () => {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    try {
      const next = repository.refreshRound ? await repository.refreshRound() : await repository.load();
      if (active.current) setData(next);
    } catch (failure) {
      if (active.current) setError(failure instanceof Error ? failure.message : "수주 분기를 불러오지 못했어요.");
    } finally { busy.current = false; if (active.current) setPending(false); }
  };
  const candidates = data?.candidates ?? [];
  const changeTab = (next: HistoryTab) => navigate({
    view: next === "review" ? "review" : "sales-pipeline",
    lens: next === "review" ? null : "companies",
    projects: next === "collaboration-history" ? "with" : null,
    message: null,
    historyCompany: next === "review" ? null : historyMemory.current.selected[next],
  });
  if (tab === "contact-history" || tab === "collaboration-history") {
    return <MessageTemplatesContext.Provider value={messageTemplates}>{dialog}<HistoryWorkspace key={tab} kind={tab} repository={historyRepository} memory={historyMemory.current}
      selectedId={params.get("historyCompany")} onTabChange={changeTab}
      scenario={repository.mode === "preview" ? params.get("historyScenario") ?? "" : ""}
      onSelect={id => { historyMemory.current.selected[tab] = id; const next = new URLSearchParams(params); if (id) next.set("historyCompany", id); else next.delete("historyCompany"); setParams(next, { replace: true }); }} /></MessageTemplatesContext.Provider>;
  }
  // Old message links open the same three-pane workspace, never a separate page.
  if (tab === "review" || tab === "messages" || params.has("message")) {
    if (loading) return <UnifiedReviewLoading />;
    if (!data) return <main className="uw-load-error" role="alert"><p>{error}</p><Button variant="outline" onClick={() => void load()}>다시 불러오기</Button></main>;
    return <MessageTemplatesContext.Provider value={messageTemplates}>{dialog}<UnifiedReviewPanel candidates={candidates} loadingRest={data.partial === true && !error} actor={actor} canManageOps={data.canManageOps === true} onTabChange={changeTab}
      owner={params.get("owner") === "all" || (message && message.owner?.id !== actor.id) ? "all" : "mine"}
      onOwnerChange={(owner) => navigate({ owner, candidate: null, message: null })}
      selectedId={detailId}
      currentRound={data.currentRound} roundError={data.roundError} retryRound={() => void retryRound()}
      pending={actionPending} error={refreshFailure?.message ?? error} change={change} onDirty={trackDirty}
      reload={refreshFailure ? () => void reloadAfterSave() : undefined} reloading={pending}
      onSelect={(id) => { void navigate({ candidate: id, message: null, view: "review" }); }} /></MessageTemplatesContext.Provider>;
  }
  return <>{dialog}<CollectionPage data={loading ? undefined : data} error={refreshFailure?.message ?? error} pending={actionPending} change={change}
    onOpen={(id) => { void navigate({ view: "review", candidate: id, owner: candidates.find((item) => item.id === id)?.owner?.id === actor.id ? "mine" : "all" }); }} /></>;
}
