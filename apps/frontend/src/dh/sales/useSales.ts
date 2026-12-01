import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { Actor } from "../listup/review/contracts";
import { SalesApi, type SalesBoard } from "./salesApi";

/** 수주 관리 화면 공통: 시즌(주소의 season)과 보드 데이터, 회원 목록. */
export function useSales() {
  const api = useMemo(() => new SalesApi(), []);
  const [params, setParams] = useSearchParams();
  const season = params.get("season") ?? undefined;
  const [board, setBoard] = useState<SalesBoard | null>(null);
  const [error, setError] = useState("");
  const [people, setPeople] = useState<{ me: Actor; members: Actor[] } | null>(null);
  const reload = useCallback(async () => {
    setError("");
    try {
      setBoard(await api.load(season));
    } catch (e) {
      setError(e instanceof Error ? e.message : "수주 현황을 불러오지 못했습니다.");
    }
  }, [api, season]);
  useEffect(() => {
    void reload();
  }, [reload]);
  useEffect(() => {
    void api.members().then(setPeople).catch(() => setPeople(null));
  }, [api]);
  const pickSeason = (label: string) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      next.set("season", label);
      return next;
    });
  return { api, board, setBoard, error, reload, season: board?.season ?? season, pickSeason, people };
}
