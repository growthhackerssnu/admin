import { useMemo } from "react";
import { ChipPicker } from "@/projects/components/ChipPicker";
import { RoundAvatar } from "./person-avatar";

// 한 사람 고르기(담당자·사전조사 담당자·출석 이름 등). 프로젝트 PM·참여인원 칸(PeoplePicker)과 같은
// 칩 입력이라 고른 사람과 목록 모두 동그란 프로필 사진(없으면 이름 첫 글자)과 함께 보인다.
// 검색은 이름·초성·hint(기수 등)로 한다. 칩의 x로 비우면 null을 넘긴다.
export interface PersonOption {
  id: string;
  name: string;
  /** 그핵드인 프로필 사진. 없으면 이름 첫 글자. */
  photo?: string | null;
  /** 이름 옆 작은 글씨(기수 등). 검색에도 쓴다. */
  hint?: string;
}

export function PersonSelect({
  id,
  people,
  value,
  onChange,
  disabled,
  loading,
  placeholder = "이름으로 검색",
  emptyText = "고를 수 있는 사람이 없어요",
}: {
  id?: string;
  people: PersonOption[];
  value: string | null;
  onChange: (id: string | null) => void;
  disabled?: boolean;
  loading?: boolean;
  placeholder?: string;
  emptyText?: string;
}) {
  const options = useMemo(
    () =>
      people.map((p) => ({
        value: p.id,
        label: p.name,
        hint: p.hint,
        avatar: <RoundAvatar src={p.photo} name={p.name} size={20} />,
      })),
    [people],
  );
  return (
    <ChipPicker
      id={id}
      max={1}
      options={options}
      value={value ? [value] : []}
      onChange={(next) => onChange(next[0] ?? null)}
      disabled={disabled}
      loading={loading}
      placeholder={placeholder}
      emptyText={emptyText}
    />
  );
}
