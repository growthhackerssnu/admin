import { useEffect, useState } from "react";
import { CalendarClock, AlarmClock, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Actor } from "./contracts";
import { dateTimeLabel, dayLabel, type Agenda, type CrmApi } from "./crm";
import { EngagementDialog, type SearchCompanies } from "./CrmDialogs";
import "./crm.css";

/** 기업 관리 상단: 다가오는 미팅·기한 지난 할 일과 컨택 추가. 항목을 누르면 그 기업 상세를 연다. */
export function CrmAgenda({
  api,
  actor,
  members,
  searchCompanies,
  refreshKey,
  onOpenCompany,
  onChanged,
}: {
  api: CrmApi;
  actor: Actor;
  members: Actor[];
  searchCompanies: SearchCompanies;
  refreshKey: number;
  onOpenCompany: (companyId: string) => void;
  onChanged: () => void;
}) {
  const [agenda, setAgenda] = useState<Agenda>();
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    let active = true;
    void api
      .loadAgenda()
      .then((a) => active && setAgenda(a))
      .catch(() => active && setAgenda(undefined));
    return () => {
      active = false;
    };
  }, [api, refreshKey]);
  const meetings = agenda?.upcomingMeetings ?? [];
  const late = agenda?.overdueActions ?? [];
  return (
    <section className="crm-agenda" aria-label="다가오는 일정">
      <div className="crm-agenda-col">
        <h2>
          <CalendarClock size={15} aria-hidden /> 다가오는 미팅 <span className="hw-muted">{meetings.length}</span>
        </h2>
        {meetings.length ? (
          <ul>
            {meetings.slice(0, 4).map((m) => (
              <li key={m.id}>
                <button type="button" onClick={() => onOpenCompany(m.company.id)}>
                  <strong>{m.company.name}</strong>
                  <span>
                    {dateTimeLabel(m.occurredAt)}
                    {m.location ? ` · ${m.location}` : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="hw-muted">2주 안에 잡힌 미팅이 없습니다.</p>
        )}
      </div>
      <div className="crm-agenda-col" data-alert={late.length > 0 || undefined}>
        <h2>
          <AlarmClock size={15} aria-hidden /> 기한 지난 할 일 <span className="hw-muted">{late.length}</span>
        </h2>
        {late.length ? (
          <ul>
            {late.slice(0, 4).map((e) => (
              <li key={e.id}>
                <button type="button" onClick={() => onOpenCompany(e.company.id)}>
                  <strong>{e.company.name}</strong>
                  <span>
                    {e.nextAction} · {e.nextActionDueDate ? dayLabel(e.nextActionDueDate) : ""} · {e.owner.name}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="hw-muted">밀린 할 일이 없습니다.</p>
        )}
      </div>
      <div className="crm-agenda-add">
        <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
          <Plus size={15} />
          컨택 추가
        </Button>
        <p className="hw-muted">인바운드·소개도 여기서</p>
      </div>
      <EngagementDialog
        open={adding}
        onOpenChange={setAdding}
        api={api}
        members={members}
        actor={actor}
        searchCompanies={searchCompanies}
        onCreated={(e) => {
          onChanged();
          onOpenCompany(e.company.id);
        }}
      />
    </section>
  );
}
