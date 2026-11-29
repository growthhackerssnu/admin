import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { WorkspaceError } from "@/components/ui/workspace-error";
import type { SalesSettings } from "./salesApi";

// 서버 src/dh/lib/crm/sales.ts의 defaultKickoffMonthDay와 같은 값(분기별 기본 킥오프).
const defaultMonthDay: Record<number, string> = { 1: "01-05", 2: "03-30", 3: "06-29", 4: "09-28" };
/** 이번 분기부터 네 시즌. */
function upcomingSeasons(now = new Date()) {
  const out: { label: string; fallback: string }[] = [];
  let index = now.getFullYear() * 4 + Math.floor(now.getMonth() / 3);
  for (let i = 0; i < 5; i++, index++) {
    const year = Math.floor(index / 4);
    const quarter = (index % 4) + 1;
    out.push({ label: `${String(year % 100).padStart(2, "0")}-${quarter}Q`, fallback: `${year}-${defaultMonthDay[quarter]}` });
  }
  return out;
}

/** 대협 설정 > 수주 관리: 팔로업 간격, 정규·방학 시즌 목표, 시즌별 킥오프. */
export function SalesSettingsForm({ api }: { api: { settings(): Promise<SalesSettings>; saveSettings(v: SalesSettings): Promise<SalesSettings> } }) {
  const [value, setValue] = useState<SalesSettings | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    void api.settings().then(setValue).catch((e) => setError(e instanceof Error ? e.message : "설정을 불러오지 못했습니다."));
  }, [api]);
  if (error) return <WorkspaceError message={error} />;
  if (!value) return <p className="uw-ops-loading" role="status">수주 관리 설정을 불러오는 중…</p>;
  const num = (key: "followUpDays" | "regularTarget" | "vacationTarget", raw: string) =>
    setValue({ ...value, [key]: Math.max(0, Math.round(Number(raw) || 0)) });
  const seasons = upcomingSeasons();
  return (
    <form
      className="uw-sales-settings"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
          setValue(await api.saveSettings(value));
          toast.success("수주 관리 설정을 저장했어요.");
        } catch (failure) {
          toast.error(failure instanceof Error ? failure.message : "저장하지 못했습니다.");
        } finally {
          setSaving(false);
        }
      }}
    >
      <p className="hw-muted">오늘 할 일·시즌 파이프라인이 쓰는 값이에요. 시즌 목표는 그 시즌을 목표로 확정된 컨택·프로젝트(사이드 포함) 기업 수와 견줘요.</p>
      <div className="uw-ops-fields">
        <Field>
          <FieldLabel htmlFor="sales-followup">회신 대기 팔로업 간격(일)</FieldLabel>
          <Input id="sales-followup" type="number" min={1} max={30} value={value.followUpDays} onChange={(e) => num("followUpDays", e.target.value)} />
          <FieldDescription>이 간격의 두 배가 지나도록 다음 할 일이 없으면 "멈춘 곳"에 올라와요.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="sales-regular">정규 시즌(2Q·4Q) 목표</FieldLabel>
          <Input id="sales-regular" type="number" min={0} max={50} value={value.regularTarget} onChange={(e) => num("regularTarget", e.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="sales-vacation">방학 시즌(1Q·3Q) 목표</FieldLabel>
          <Input id="sales-vacation" type="number" min={0} max={50} value={value.vacationTarget} onChange={(e) => num("vacationTarget", e.target.value)} />
        </Field>
      </div>
      <fieldset className="uw-ops-members">
        <legend>시즌별 킥오프 날짜 — 비우면 기본값(1Q 1월 초 · 2Q 3월 말 · 3Q 6월 말 · 4Q 9월 말)</legend>
        {seasons.map((s) => (
          <Field key={s.label}>
            <FieldLabel htmlFor={`kickoff-${s.label}`}>{s.label}</FieldLabel>
            <Input
              id={`kickoff-${s.label}`}
              type="date"
              value={value.kickoffs[s.label] ?? ""}
              placeholder={s.fallback}
              onChange={(e) => {
                const kickoffs = { ...value.kickoffs };
                if (e.target.value) kickoffs[s.label] = e.target.value;
                else delete kickoffs[s.label];
                setValue({ ...value, kickoffs });
              }}
            />
            <FieldDescription>{value.kickoffs[s.label] ? "직접 정함" : `기본 ${s.fallback}`}</FieldDescription>
          </Field>
        ))}
      </fieldset>
      <Button type="submit" disabled={saving || value.followUpDays < 1}>저장</Button>
    </form>
  );
}
