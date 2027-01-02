import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Braces } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { HeaderIconButton } from "@/components/ui/header-icon-button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { TemplateHighlight } from "../dh/listup/review/TemplateHighlight";
import { SaveBar } from "./SaveBar";
import { getInviteMail, saveInviteMail, type InviteMail } from "../portal/lib/api";

// 새 회원에게 보내는 Slack 초대 메일 문구. 'Slack·드라이브 초대' 창(portal/components/WorkspaceInvite.tsx)이 이 문구로 보낸다.
export function InviteMailEditor({ token }: { token: string }) {
  const [saved, setSaved] = useState<InviteMail>();
  const [draft, setDraft] = useState({ subject: "", body: "" });
  const [saving, setSaving] = useState(false);
  const body = useRef<HTMLTextAreaElement>(null);
  const afterMenu = useRef<(() => void) | null>(null);
  const accept = (mail: InviteMail) => {
    setSaved(mail);
    setDraft({ subject: mail.subject, body: mail.body });
  };
  useEffect(() => {
    getInviteMail(token).then(accept, (e) => toast.error(e instanceof Error ? e.message : "초대 메일 문구를 불러오지 못했어요."));
  }, [token]);
  if (!saved) return null;
  const known = new Set(saved.fields);

  const dirty = draft.subject !== saved.subject || draft.body !== saved.body;
  async function save() {
    setSaving(true);
    try {
      accept(await saveInviteMail(token, draft));
      toast.success("초대 메일 문구를 저장했어요.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "저장하지 못했어요.");
    } finally {
      setSaving(false);
    }
  }
  const insert = (name: string) => {
    const el = body.current!;
    const [start, end] = [el.selectionStart, el.selectionEnd];
    const text = `{{${name}}}`;
    setDraft((prev) => ({ ...prev, body: prev.body.slice(0, start) + text + prev.body.slice(end) }));
    // 메뉴가 닫힌 뒤에 본문으로 초점을 옮긴다.
    afterMenu.current = () => {
      el.focus();
      el.setSelectionRange(start + text.length, start + text.length);
    };
  };

  return (
    <section className="recruit-settings" aria-label="Slack 초대 메일">
      <Field>
        <FieldLabel htmlFor="invite-mail-subject">제목</FieldLabel>
        <TemplateHighlight value={draft.subject} known={known}>
          <Input id="invite-mail-subject" maxLength={200} value={draft.subject} onChange={(e) => setDraft((prev) => ({ ...prev, subject: e.target.value }))} />
        </TemplateHighlight>
      </Field>
      <Field>
        <div className="invite-mail__label">
          <FieldLabel htmlFor="invite-mail-body">본문</FieldLabel>
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild><HeaderIconButton icon={Braces} label="자리 넣기" /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" onCloseAutoFocus={(event) => {
              if (!afterMenu.current) return;
              event.preventDefault();
              afterMenu.current();
              afterMenu.current = null;
            }}>
              {saved.fields.map((name) => <DropdownMenuItem key={name} onSelect={() => insert(name)}>{name}</DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <TemplateHighlight value={draft.body} known={known} multiline>
          <Textarea id="invite-mail-body" ref={body} rows={12} maxLength={5000} value={draft.body} onChange={(e) => setDraft((prev) => ({ ...prev, body: e.target.value }))} />
        </TemplateHighlight>
      </Field>
      <SaveBar dirty={dirty} saving={saving} disabled={!draft.subject.trim() || !draft.body.trim()} onReset={() => accept(saved)} onSave={() => void save()} />
    </section>
  );
}
