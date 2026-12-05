import { useState } from "react";
import { LiveNumber } from "@/components/ui/live-number";
import { Link } from "react-router-dom";
import { GitMerge, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { WorkspaceError } from "@/components/ui/workspace-error";
import { EMAIL_ERROR, isEmailOrEmpty } from "@/lib/email";
import { CompanyForm } from "../listup/review/CompanyCrmPanel";
import { EngagementDialog, MergeDialog } from "../listup/review/CrmDialogs";
import type { CompanyCrm, Engagement } from "../listup/review/crm";
import { pipelineStageLabel } from "../listup/review/historyContracts";
import { ownersLabel, seasonOfQuarter } from "./salesApi";
import type { Actor } from "../listup/review/contracts";
import { salesPath, type SalesApi } from "./salesApi";

// 컨택 상세(기업 페이지) 오른쪽 칸: 예전 '기업 상세'에 있던 기업 정보 수정·기업 합치기·다른 컨택·컨택 추가·상대 담당자 추가.
// 기업 페이지는 이 화면 하나다(SalesDeal).

export function CompanyInfoCard({ api, crm, onChanged }: { api: SalesApi; crm: CompanyCrm; onChanged: () => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [merging, setMerging] = useState(false);
  return (
    <section className="sales-card sales-side-card" aria-label="기업 정보">
      <div className="sales-side-head">
        <h2>기업 정보</h2>
        {!editing && (
          <Button variant="ghost" size="icon" aria-label="기업 정보 수정" title="수정" onClick={() => setEditing(true)}>
            <Pencil size={14} aria-hidden />
          </Button>
        )}
      </div>
      {editing ? (
        <CompanyForm
          crm={crm}
          onCancel={() => setEditing(false)}
          onSave={async (patch) => {
            const { sameName } = await api.crm.updateCompany(crm.company.id, patch);
            toast.success("기업 정보를 저장했습니다.");
            if (sameName.length) toast.info(`같은 이름의 기업이 ${sameName.length}곳 더 있습니다. 같은 기업이면 "기업 합치기"로 합쳐주세요.`);
            setEditing(false);
            await onChanged();
          }}
        />
      ) : (
        <>
          <span>
            <strong>{crm.company.name}</strong>
            {crm.company.aliases.length > 0 && <span className="sales-muted"> · {crm.company.aliases.join(", ")}</span>}
          </span>
          {crm.company.description && <span className="sales-muted">{crm.company.description}</span>}
        </>
      )}
      {crm.canManage && (
        <>
          <Button variant="outline" size="sm" onClick={() => setMerging(true)}>
            <GitMerge size={14} aria-hidden /> 기업 합치기
          </Button>
          <MergeDialog
            open={merging}
            onOpenChange={setMerging}
            api={api.crm}
            target={{ id: crm.company.id, name: crm.company.name }}
            searchCompanies={(query) => api.searchCompanies(query)}
            onMerged={() => void onChanged()}
          />
        </>
      )}
    </section>
  );
}

const engagementTitle = (e: Engagement) =>
  `${e.targetQuarter ? `${seasonOfQuarter(e.targetQuarter)} · ` : ""}${pipelineStageLabel(e.stage)}`;

export function EngagementsCard({
  api,
  crm,
  currentId,
  actor,
  members,
}: {
  api: SalesApi;
  crm: CompanyCrm;
  currentId: string | null;
  actor: Actor | null;
  members: Actor[];
}) {
  const [adding, setAdding] = useState(false);
  return (
    <section className="sales-card sales-side-card" aria-label="이 기업의 컨택">
      <div className="sales-side-head">
        <h2>컨택 <LiveNumber value={crm.engagements.length} unit="건" /></h2>
        {actor && (
          <Button variant="ghost" size="icon" aria-label="컨택 추가" title="컨택 추가" onClick={() => setAdding(true)}>
            <Plus size={15} aria-hidden />
          </Button>
        )}
      </div>
      {!crm.engagements.length && <span className="sales-muted">아직 컨택이 없어요.</span>}
      {crm.engagements.map((e) =>
        e.id === currentId ? (
          <span key={e.id}>
            <strong>{engagementTitle(e)}</strong> <span className="sales-muted">· 지금 보는 컨택</span>
          </span>
        ) : (
          <Link key={e.id} to={salesPath.deal(crm.company.id, e.id)}>
            {engagementTitle(e)} <span className="sales-muted">· {ownersLabel(e)}</span>
          </Link>
        ),
      )}
      {actor && (
        <EngagementDialog
          open={adding}
          onOpenChange={setAdding}
          api={api.crm}
          members={members}
          actor={actor}
          company={{ id: crm.company.id, name: crm.company.name }}
          contacts={crm.contacts}
          onCreated={(created) => {
            window.location.assign(salesPath.deal(crm.company.id, created.id));
          }}
        />
      )}
    </section>
  );
}

/** 상대 담당자: 이 기업 관계자 중에서 고르거나 새로 추가한다. */
export function CounterpartPicker({
  api,
  crm,
  engagement,
  onChanged,
}: {
  api: SalesApi;
  crm: CompanyCrm;
  engagement: Engagement;
  onChanged: () => Promise<void>;
}) {
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: "", title: "", email: "", phone: "" });
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const save = async (patch: Parameters<SalesApi["crm"]["updateEngagement"]>[1]) => {
    setPending(true);
    setError("");
    try {
      await api.crm.updateEngagement(engagement.id, patch);
      toast.success("상대 담당자를 정했어요.");
      setAdding(false);
      setForm({ name: "", title: "", email: "", phone: "" });
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "저장하지 못했어요.");
    } finally {
      setPending(false);
    }
  };
  return (
    <>
      {!adding && (
        // 노션처럼: '바꾸기'를 누르면 이 기업 관계자 목록이 뜨고, 맨 아래에서 새로 추가한다.
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" disabled={pending} className="sales-side-action">
              {engagement.counterpart ? "바꾸기" : "정하기"}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="sales-counterpart-menu">
            {crm.contacts.length > 0 && (
              <>
                <DropdownMenuRadioGroup
                  value={engagement.counterpart?.id ?? ""}
                  onValueChange={(v) => void save({ counterpartContactId: v || null })}
                >
                  {crm.contacts.map((c) => (
                    <DropdownMenuRadioItem key={c.id} value={c.id}>
                      <span className="sales-counterpart-option">
                        <b>{c.name}</b>
                        {c.title && <small>{c.title}</small>}
                      </span>
                    </DropdownMenuRadioItem>
                  ))}
                  <DropdownMenuRadioItem value="">
                    <span className="sales-muted">없음</span>
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuItem onSelect={() => setAdding(true)}>
              <Plus size={14} aria-hidden /> 새 상대 담당자
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {adding ? (
        <form
          className="sales-counterpart-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!form.name.trim() || !isEmailOrEmpty(form.email)) return;
            void save({
              newCounterpart: {
                name: form.name.trim(),
                title: form.title.trim() || null,
                email: form.email.trim() || null,
                phone: form.phone.trim() || null,
              },
            });
          }}
        >
          <Input autoFocus placeholder="이름" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <Input placeholder="직함" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <Input type="email" placeholder="이메일" aria-invalid={!isEmailOrEmpty(form.email)} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          {!isEmailOrEmpty(form.email) && <span className="sales-when" data-tone="danger">{EMAIL_ERROR}</span>}
          <Input type="tel" placeholder="전화번호" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <div className="sales-row-buttons">
            <Button type="button" variant="outline" size="sm" onClick={() => setAdding(false)}>
              취소
            </Button>
            <Button type="submit" size="sm" disabled={pending || !form.name.trim() || !isEmailOrEmpty(form.email)}>
              추가
            </Button>
          </div>
        </form>
      ) : null}
      {error && <WorkspaceError message={error} />}
    </>
  );
}
