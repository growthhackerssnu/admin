import { useMemo } from "react";
import { Select } from "antd";
import { matchesQuery } from "@/projects/lib/projectForm";
import { RoundAvatar } from "./person-avatar";
import "./person-select.css";

// 한 사람 고르기(담당자·사전조사 담당자·출석 이름·청구인 등). 한 칸에 한 명만 들어가는 드롭다운이라
// 여러 명을 담는 칩 입력(PeoplePicker)과 모양을 다르게 한다. 고른 사람과 목록 모두 동그란 프로필 사진
// (없으면 이름 첫 글자)과 함께 보인다. 검색은 이름·초성·hint(기수 등)로 한다. 지우면 null을 넘긴다.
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
        search: [p.name, p.hint ?? ""],
        label: (
          <span className="person-select__option">
            <RoundAvatar src={p.photo} name={p.name} size={20} />
            <span>{p.name}</span>
            {p.hint && <small className="person-select__hint">{p.hint}</small>}
          </span>
        ),
      })),
    [people],
  );
  return (
    <Select
      id={id}
      showSearch
      allowClear
      value={value ?? undefined}
      options={options}
      onChange={(next: string | undefined) => onChange(next ?? null)}
      filterOption={(input, option) =>
        Boolean(option?.search.some((text) => matchesQuery(text, input)))
      }
      disabled={disabled}
      loading={loading}
      placeholder={placeholder}
      notFoundContent={emptyText}
      style={{ minWidth: 160, width: "100%" }}
      popupMatchSelectWidth={false}
    />
  );
}
