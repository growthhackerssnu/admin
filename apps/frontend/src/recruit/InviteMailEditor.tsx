import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AppButton as Button } from "@/components/ui/app-button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { getInviteMail, saveInviteMail, type InviteMail } from "../portal/lib/api";

// 새 회원에게 보내는 Slack 초대 메일 문구. 'Slack·구드 초대' 창(portal/components/WorkspaceInvite.tsx)이 이 문구로 보낸다.
export function InviteMailEditor({ token }: { token: string }) {
  const [saved, setSaved] = useState<InviteMail>();
  const [draft, setDraft] = useState({ subject: "", body: "" });
  const [saving, setSaving] = useState(false);
  const body = useRef<HTMLTextAreaElement>(null);
  const accept = (mail: InviteMail) => {
    setSaved(mail);
    setDraft({ subject: mail.subject, body: mail.body });
  };
  useEffect(() => {
    getInviteMail(token).then(accept, (e) => toast.error(e instanceof Error ? e.message : "초대 메일 문구를 불러오지 못했어요."));
  }, [token]);
  if (!saved) return null;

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
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + text.length, start + text.length);
    });
  };

  return (
    <section className="recruit-settings" aria-label="Slack 초대 메일" id="invite-mail">
      <div className="recruit-settings__head">
        <strong>Slack 초대 메일</strong>
        <Button type="primary" onClick={() => void save()} loading={saving} disabled={!dirty || !draft.subject.trim() || !draft.body.trim()}>
          저장
        </Button>
      </div>
      <Field>
        <FieldLabel htmlFor="invite-mail-subject">제목</FieldLabel>
        <Input id="invite-mail-subject" maxLength={200} value={draft.subject} onChange={(e) => setDraft((prev) => ({ ...prev, subject: e.target.value }))} />
      </Field>
      <Field>
        <FieldLabel htmlFor="invite-mail-body">본문</FieldLabel>
        <Textarea id="invite-mail-body" ref={body} rows={10} maxLength={5000} value={draft.body} onChange={(e) => setDraft((prev) => ({ ...prev, body: e.target.value }))} />
      </Field>
      <div className="flex flex-wrap gap-2" role="group" aria-label="본문에 넣기">
        {saved.fields.map((name) => (
          <Button key={name} size="small" onClick={() => insert(name)}>
            {`{{${name}}}`}
          </Button>
        ))}
      </div>
    </section>
  );
}
