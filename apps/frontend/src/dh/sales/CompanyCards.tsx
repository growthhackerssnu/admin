import { forwardRef, useState, type ComponentProps, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Contact, GitMerge, Globe, Pencil, Plus, Tag, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { HeaderIconButton } from "@/components/ui/header-icon-button";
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
import { OwnersName } from "./SalesParts";
import { seasonOfQuarter } from "./salesApi";
import type { Actor } from "../listup/review/contracts";
import { salesPath, type SalesApi } from "./salesApi";

// 컨택 상세(기업 페이지) 오른쪽 칸: 예전 '기업 상세'에 있던 기업 정보 수정·기업 합치기·다른 컨택·컨택 추가·상대 담당자 추가.
// 기업 페이지는 이 화면 하나다(SalesDeal).

/**
 * 오른쪽 정보 한 줄(노션 속성처럼 아이콘 + 이름 + 값). onClick이 있으면 값을 눌러 바로 고친다 — 옆에 '바꾸기' 버튼을 따로 두지 않는다.
 */
export const InfoRow = forwardRef<HTMLButtonElement, Omit<ComponentProps<"button">, "ref"> & { icon: LucideIcon; label: string }>(function InfoRow(
  { icon: Icon, label, children, className, ...props },
  ref,
) {
  const body = (
    <>
      <span className="sales-info-label"><Icon aria-hidden /> {label}</span>
      <span className="sales-info-value">{children}</span>
    </>
  );
  return props.onClick || props["aria-haspopup"] ? (
    <button ref={ref} type="button" className="sales-info-row" {...props}>{body}</button>
  ) : (
    <div className="sales-info-row">{body}</div>
  );
});

/** 기업 정보: 연필로 기업명·별칭·메일 도메인·설명을 고치고, 아래에 이 기업·컨택의 속성(children)을 모은다. */
export function CompanyInfoCard({ api, crm, website, onChanged, children }: { api: SalesApi; crm: CompanyCrm; website?: string | null; onChanged: () => Promise<void>; children?: ReactNode }) {
  const [editing, setEditing] = useState(false);
  const [merging, setMerging] = useState(false);
  return (
    <section className="sales-side-card" aria-label="기업 정보">
      <div className="sales-side-head">
        <h2>기업 정보</h2>
        <div className="sales-head-actions">
          {crm.canManage && <HeaderIconButton icon={GitMerge} label="기업 합치기" onClick={() => setMerging(true)} />}
          {!editing && <HeaderIconButton icon={Pencil} label="기업 정보 수정" onClick={() => setEditing(true)} />}
        </div>
      </div>
      {editing && (
        <CompanyForm
          crm={crm}
          onCancel={() => setEditing(false)}
          onSave={async (patch) => {
            const { sameName } = await api.crm.updateCompany(crm.company.id, patch);
            toast.success("기업 정보를 저장했어요.");
            if (sameName.length) toast.info(`같은 이름의 기업이 ${sameName.length}곳 더 있어요. 같은 기업이면 "기업 합치기"로 합쳐주세요.`);
            setEditing(false);
            await onChanged();
          }}
        />
      )}
      <div className="sales-info">
        {children}
        {website && (
          <InfoRow icon={Globe} label="홈페이지">
            <a href={website} target="_blank" rel="noreferrer">{website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}</a>
          </InfoRow>
        )}
        {crm.company.aliases.length > 0 && <InfoRow icon={Tag} label="별칭">{crm.company.aliases.join(", ")}</InfoRow>}
      </div>
      {crm.canManage && (
        <MergeDialog
          open={merging}
          onOpenChange={setMerging}
          api={api.crm}
          target={{ id: crm.company.id, name: crm.company.name, domain: crm.company.domain }}
          searchCompanies={(query) => api.searchCompanies(query)}
          onMerged={() => void onChanged()}
        />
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
  const photoOf = (id: string) => crm.photos?.[id] ?? members.find((m) => m.id === id)?.photo;
  return (
    <section className="sales-side-card" aria-label="이 기업의 컨택">
      <div className="sales-side-head">
        <h2>컨택</h2>
        <div className="sales-head-actions">
          {actor && <HeaderIconButton icon={Plus} label="컨택 추가" onClick={() => setAdding(true)} />}
        </div>
      </div>
      <div className="sales-info">
        {crm.engagements.map((e) => (
          <Link key={e.id} className="sales-info-row" aria-current={e.id === currentId ? "page" : undefined} to={salesPath.deal(crm.company.id, e.id)}>
            <span>{engagementTitle(e)}</span>
            <span className="sales-info-value"><OwnersName deal={e} photoOf={photoOf} /></span>
          </Link>
        ))}
      </div>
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
        // 노션처럼: 이름을 누르면 이 기업 관계자 목록이 뜨고, 맨 아래에서 새로 추가한다.
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <InfoRow icon={Contact} label="상대 담당자" disabled={pending} aria-haspopup="menu">
              {engagement.counterpart ? (
                <>{engagement.counterpart.name}{engagement.counterpart.title && <small>{engagement.counterpart.title}</small>}</>
              ) : (
                <span className="sales-info-empty">비어 있음</span>
              )}
            </InfoRow>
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
