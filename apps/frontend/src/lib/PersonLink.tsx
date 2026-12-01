import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getPeople, type PersonSummary } from "../hr/lib/api";
import { supabase } from "./supabase";
import { RoundAvatar } from "../components/ui/person-avatar";

// 사이트 어디서든 학회원 이름을 그핵드인 프로필(/hr/people/:id)로 잇는다.
// 그핵드인 디렉토리를 한 번만 받아 이름(공백 무시)·기수로 찾고, 한 사람으로 정해지지 않으면 글자만 보인다.
let directory: Promise<Map<string, PersonSummary[]>> | null = null;

const key = (name: string) => name.replace(/\s+/g, "");

export function loadDirectory() {
  directory ??= supabase.auth
    .getSession()
    .then(({ data }) => getPeople(data.session?.access_token ?? ""))
    .then((people) => {
      const byName = new Map<string, PersonSummary[]>();
      people.forEach((person) =>
        byName.set(key(person.name), [
          ...(byName.get(key(person.name)) ?? []),
          person,
        ]),
      );
      return byName;
    })
    .catch(() => {
      directory = null; // 다음 화면에서 다시 시도한다.
      return new Map();
    });
  return directory;
}

// 이름(공백 무시)으로 찾은 그핵드인 프로필 사진. 한 사람으로 정해지지 않으면 undefined(실루엣).
// 서버가 회원 ID로 찾아 준 사진(photo)이 있으면 그걸 쓴다. 버튼 안처럼 링크를 둘 수 없는 곳(NUT 거래 줄)에서 쓴다.
export function usePersonPhoto(name: string | undefined, photo?: string | null) {
  const [found, setFound] = useState<string | null>(null);
  useEffect(() => {
    if (photo || !name) return;
    let alive = true;
    void loadDirectory().then((byName) => {
      const matches = byName.get(key(name)) ?? [];
      if (alive) setFound(matches.length === 1 ? (matches[0]!.profileImageUrl ?? null) : null);
    });
    return () => {
      alive = false;
    };
  }, [name, photo]);
  return photo ?? found;
}

export function PersonLink({
  name,
  cohort,
  avatar = false,
  personId,
  photo,
}: {
  name: string;
  // "19기"·19 모두 받는다. 없으면 이름만으로 찾는다.
  cohort?: string | number | null;
  // true면 이름 앞에 동그란 프로필 사진(없으면 실루엣).
  avatar?: boolean;
  // 서버가 회원 ID로 이미 찾아준 그핵드인 페이지·사진. 있으면 이름으로 찾지 않는다(동명이인에 정확).
  personId?: string | null;
  photo?: string | null;
}) {
  const [match, setMatch] = useState<PersonSummary | null>(null);
  useEffect(() => {
    if (personId) return;
    let alive = true;
    const wanted = cohort == null ? null : parseInt(String(cohort), 10);
    void loadDirectory().then((byName) => {
      const matches = (byName.get(key(name)) ?? []).filter(
        (person) =>
          wanted == null || Number.isNaN(wanted) || person.cohort === wanted,
      );
      if (alive) setMatch(matches.length === 1 ? matches[0]! : null);
    });
    return () => {
      alive = false;
    };
  }, [name, cohort, personId]);

  const id = personId || match?.notionPageId;
  const face = avatar && (
    <RoundAvatar
      src={personId ? photo : match?.profileImageUrl}
      size={24}
    />
  );
  if (!id)
    return face ? (
      <span className="person-link person-link--avatar person-link--plain">
        {face}
        <span>{name}</span>
      </span>
    ) : (
      <>{name}</>
    );
  return (
    <Link
      className={face ? "person-link person-link--avatar" : "person-link"}
      to={`/hr/people/${id}`}
      title={`${name} 그핵드인 프로필`}
    >
      {face}
      {face ? <span>{name}</span> : name}
    </Link>
  );
}
