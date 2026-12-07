import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Spinner } from "@/components/ui/spinner";
import { X } from "lucide-react";
import { Link } from "react-router-dom";
import { RoundAvatar } from "@/components/ui/person-avatar";
import { getPeople, type PersonSummary } from "../../hr/lib/api";
import { supabase } from "../../lib/supabase";
import { getProjectOptions, type ProjectMember, type ProjectOptions } from "../api";
import { filterOptions, sortPeople, type PickerOption } from "../lib/projectForm";
import "./ChipPicker.css";

// 노션 사람·태그 속성처럼 고른 것은 칩으로 두고, 칸을 누르면 바로 아래에 검색 목록이 열린다.
// ↑↓로 고르고 Enter로 넣고, 빈 칸에서 Backspace는 마지막 칩을 뺀다. 목록은 포털 없이 칸 바로 아래에
// 그린다 — antd 모달과 기업 관리 패널(Radix) 어디에 넣어도 같은 모양·같은 동작이다.

export interface ChipOption extends PickerOption {
  avatar?: ReactNode;
}

export function ChipPicker({
  id,
  options,
  value,
  onChange,
  placeholder = "검색",
  max,
  createLabel,
  createValue = (query) => query,
  onQueryChange,
  filter = true,
  loading,
  disabled,
  emptyText = "결과 없음",
  chipHref,
  chipRemovable = true,
  needQuery = false,
}: {
  id?: string;
  options: ChipOption[];
  value: string[];
  onChange: (value: string[]) => void;
  placeholder?: string;
  /** 이만큼 고르면 입력칸을 숨긴다(기업은 1). */
  max?: number;
  /** 주면 목록에 없는 글자도 "추가" 항목으로 넣을 수 있다. */
  createLabel?: (query: string) => string;
  createValue?: (query: string) => string;
  /** 서버에서 검색할 때 검색어를 받는다(이때는 filter={false}로 받은 목록을 그대로 쓴다). */
  onQueryChange?: (query: string) => void;
  filter?: boolean;
  loading?: boolean;
  disabled?: boolean;
  /** 칩을 눌렀을 때 갈 주소(없으면 칩은 글자만). */
  chipHref?: (value: string) => string;
  emptyText?: string;
  /** false면 칩의 ✕를 숨긴다(바꾸기만 되고 비울 수는 없는 칸). */
  chipRemovable?: boolean;
  /** true면 한 글자라도 쳐야 목록을 연다(칸만 눌러도 사람 이름이 쏟아지지 않게). */
  needQuery?: boolean;
}) {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  // 서버 검색 결과가 바뀌어도 이미 고른 칩의 이름·사진은 남긴다.
  const seen = useRef(new Map<string, ChipOption>());
  for (const o of options) seen.current.set(o.value, o);

  const q = query.trim();
  const shown = useMemo(
    () => (filter ? filterOptions(options, q, value) : options.filter((o) => !value.includes(o.value))).slice(0, 50),
    [options, q, value, filter],
  );
  const canCreate =
    Boolean(createLabel && q) &&
    !value.includes(createValue(q)) &&
    !options.some((o) => o.label.toLowerCase() === q.toLowerCase());
  const rows: { key: string; option?: ChipOption; create?: string }[] = [
    ...shown.map((option) => ({ key: option.value, option })),
    ...(canCreate ? [{ key: `create:${q}`, create: createValue(q) }] : []),
  ];
  const full = max !== undefined && value.length >= max;

  useEffect(() => setActive(0), [q, open]);
  // 목록이 열려 있을 때 Esc는 목록만 닫는다. Radix 패널은 document 캡처 단계에서 Esc를 받으므로 그보다 먼저(window 캡처) 막는다.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.activeElement !== input.current) return;
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  const changeQuery = (next: string) => {
    setQuery(next);
    setOpen(true);
    onQueryChange?.(next);
  };
  const add = (next: string) => {
    onChange(max === 1 ? [next] : [...value, next]);
    changeQuery("");
    if (max !== undefined && value.length + 1 >= max) setOpen(false);
  };
  const remove = (gone: string) => {
    onChange(value.filter((v) => v !== gone));
    input.current?.focus();
  };

  return (
    <div className={`chip-picker${disabled ? " chip-picker--disabled" : ""}${open ? " chip-picker--open" : ""}`}>
      <div className="chip-picker__box" onMouseDown={(e) => {
        if (disabled || e.target === input.current) return;
        e.preventDefault();
        input.current?.focus();
        setOpen(true);
      }}>
        {value.map((v) => {
          const o = seen.current.get(v);
          return (
            <span key={v} className="chip-picker__chip">
              {chipHref ? (
                // 칩을 누르면 그 대상 페이지로(사람 칩 → 그핵드인 프로필). 칸 포커스는 열지 않는다.
                <Link className="chip-picker__link" to={chipHref(v)} onMouseDown={(e) => e.stopPropagation()}>
                  {o?.avatar}
                  <span>{o?.label ?? v}</span>
                  {o?.hint && <small>{o.hint}</small>}
                </Link>
              ) : (
                <>
                  {o?.avatar}
                  <span>{o?.label ?? v}</span>
                  {o?.hint && <small>{o.hint}</small>}
                </>
              )}
              {!disabled && chipRemovable && (
                <button
                  type="button"
                  className="chip-picker__remove"
                  aria-label={`${o?.label ?? v} 빼기`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => remove(v)}
                >
                  <X size={12} />
                </button>
              )}
            </span>
          );
        })}
        {!full && !disabled && (
          <input
            ref={input}
            id={id}
            className="chip-picker__input"
            value={query}
            placeholder={value.length ? "" : placeholder}
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            autoComplete="off"
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onChange={(e) => changeQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return; // 한글 조합 중 Enter·화살표는 IME 몫
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setOpen(true);
                if (rows.length) setActive((i) => (i + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length);
              } else if (e.key === "Enter") {
                e.preventDefault(); // 폼 제출 막기
                const row = rows[active];
                if (open && row) add(row.option?.value ?? row.create!);
              } else if (e.key === "Backspace" && !query && value.length) {
                remove(value[value.length - 1] as string);
              }
            }}
          />
        )}
      </div>
      {open && !full && !disabled && (!needQuery || q) && (
        <ul className="chip-picker__list" id={listId} role="listbox">
          {rows.map((row, i) => (
            <li
              key={row.key}
              role="option"
              aria-selected={i === active}
              className={i === active ? "is-active" : undefined}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                add(row.option?.value ?? row.create!);
              }}
            >
              {row.option ? (
                <>
                  {row.option.avatar}
                  <span>{row.option.label}</span>
                  {row.option.hint && <small>{row.option.hint}</small>}
                </>
              ) : (
                <span className="chip-picker__create">{createLabel!(q)}</span>
              )}
            </li>
          ))}
          {!rows.length && <li className="chip-picker__empty">{loading ? <Spinner aria-label="불러오는 중" /> : emptyText}</li>}
        </ul>
      )}
    </div>
  );
}

// --- 사람(그핵드인 명단) ---

let peoplePromise: Promise<PersonSummary[]> | null = null;

// 그핵드인 명단(지금 드롭다운이 쓰던 /api/v1/people). 화면 사이에서 한 번만 받는다.
export function usePeople(): PersonSummary[] | undefined {
  const [people, setPeople] = useState<PersonSummary[]>();
  useEffect(() => {
    let alive = true;
    peoplePromise ??= supabase.auth.getSession().then(({ data }) => {
      if (!data.session) throw new Error("로그인이 필요합니다.");
      return getPeople(data.session.access_token, data.session.user.id);
    });
    peoplePromise.then(
      (list) => alive && setPeople(list),
      () => {
        peoplePromise = null;
        if (alive) setPeople([]);
      },
    );
    return () => {
      alive = false;
    };
  }, []);
  return people;
}

/** 사람 고르기. known: 명단에 없을 수도 있는 이미 연결된 사람(상세의 참여인원). */
export function PeoplePicker({
  id,
  people,
  known = [],
  value,
  onChange,
  disabled,
}: {
  id?: string;
  people: PersonSummary[] | undefined;
  known?: ProjectMember[];
  value: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
}) {
  const options = useMemo<ChipOption[]>(() => {
    const list = sortPeople([
      ...(people ?? []).map((p) => ({ id: p.notionPageId, name: p.name, cohort: p.cohort, photo: p.profileImageUrl, team: p.team })),
      ...known
        .filter((m) => !people?.some((p) => p.notionPageId === m.notionPageId))
        .map((m) => ({ id: m.notionPageId, name: m.name, cohort: m.cohort, photo: m.photo ?? null, team: [] as string[] })),
    ]);
    return list.map((p) => ({
      value: p.id,
      label: p.name,
      hint: `${p.cohort}기`,
      keywords: p.team,
      avatar: <RoundAvatar src={p.photo} name={p.name} size={20} />,
    }));
  }, [people, known]);
  return (
    <ChipPicker
      id={id}
      options={options}
      value={value}
      onChange={onChange}
      placeholder="이름·기수로 검색"
      loading={!people}
      disabled={disabled}
      emptyText="그핵드인 명단에 없는 이름이에요"
      needQuery
      chipHref={(id) => `/hr/people/${id}`}
    />
  );
}

// --- 산업 분류·기술분류 선택지 ---

let optionsPromise: Promise<ProjectOptions> | null = null;

// Notion DB 옵션(서버 1시간 캐시). 못 받아도 새 이름은 직접 넣을 수 있다.
export function useProjectOptions(): ProjectOptions {
  const [options, setOptions] = useState<ProjectOptions>({ technology: [], industry: [] });
  useEffect(() => {
    let alive = true;
    optionsPromise ??= getProjectOptions();
    optionsPromise.then(
      (o) => alive && setOptions(o),
      () => {
        optionsPromise = null;
      },
    );
    return () => {
      alive = false;
    };
  }, []);
  return options;
}

/** 새로 만든 이름이 다음 폼의 선택지에 보이게 캐시를 비운다. */
export function forgetProjectOptions(): void {
  optionsPromise = null;
}

/** 산업 분류·기술분류: 기존 옵션에서 고르거나 새 이름을 쳐서 추가(Notion이 옵션을 만든다). */
export function TagPicker({
  id,
  options,
  value,
  onChange,
  disabled,
}: {
  id?: string;
  options: string[];
  value: string[];
  onChange: (value: string[]) => void;
  disabled?: boolean;
}) {
  const chips = useMemo(() => options.map((label) => ({ value: label, label })), [options]);
  return (
    <ChipPicker
      id={id}
      options={chips}
      value={value}
      onChange={onChange}
      placeholder="검색하거나 새 항목 입력"
      createLabel={(q) => `+ "${q}" 추가`}
      createValue={(q) => q.slice(0, 100)}
      disabled={disabled}
      emptyText="항목이 없어요. 입력해서 추가하세요"
    />
  );
}
