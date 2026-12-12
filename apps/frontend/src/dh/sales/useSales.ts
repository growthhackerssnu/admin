import { useDhParams } from "@/dh/dhRoutes";
import { useCallback, useEffect, useMemo, useState } from "react";

import { useAppRole } from "@/components/ui/app-shell";
import { useNavAccess } from "@/components/ui/use-nav-access";
import type { Actor } from "../listup/review/contracts";
import { isExternalLead, SalesApi, type SalesBoard } from "./salesApi";

/** 지금 보는 사람이 관리자·대외협력 팀장인지(사이드바와 같은 /me 직책). 팀장 전용 버튼을 숨기는 데 쓴다. */
export function useIsExternalLead() {
  const role = useAppRole();
  return isExternalLead(role, useNavAccess(role).opsRoles);
}

/** 수주 관리 화면 공통: 시즌(주소의 season)과 보드 데이터, 회원 목록. */
// 탭(이번 주·파이프라인·재컨택)을 옮길 때 지난 현황을 먼저 보여주고 뒤에서 새로 받는다(빈 칸 깜빡임 방지).
// 시즌을 고르지 않은 화면은 "" 키에 둔다.
const boardCache = new Map<string, SalesBoard>();
let peopleCache: { me: Actor; members: Actor[] } | null = null;

export function useSales() {
  const api = useMemo(() => new SalesApi(), []);
  const [params, setParams] = useDhParams();
  const season = params.get("season") ?? undefined;
  const [board, setBoardState] = useState<SalesBoard | null>(() => boardCache.get(season ?? "") ?? null);
  const setBoard: typeof setBoardState = (next) =>
    setBoardState((prev) => {
      const value = typeof next === "function" ? next(prev) : next;
      if (value) boardCache.set(season ?? "", value);
      return value;
    });
  const [error, setError] = useState("");
  const [people, setPeople] = useState<{ me: Actor; members: Actor[] } | null>(peopleCache);
  const reload = useCallback(async () => {
    setError("");
    try {
      const next = await api.load(season);
      boardCache.set(season ?? "", next);
      setBoardState(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "수주 현황을 불러오지 못했어요.");
    }
  }, [api, season]);
  useEffect(() => {
    void reload();
  }, [reload]);
  useEffect(() => {
    void api.members().then((p) => setPeople((peopleCache = p))).catch(() => setPeople(peopleCache));
  }, [api]);
  const pickSeason = (label: string) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      next.set("season", label);
      return next;
    });
  return { api, board, setBoard, error, reload, season: board?.season ?? season, pickSeason, people };
}
