import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AppButton as Button } from "@/components/ui/app-button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PersonSelect, type PersonOption } from "@/components/ui/person-select";
import { supabase } from "@/lib/supabase";
import { chooseTheme, refreshBirthdays } from "@/lib/season";

// 마스터 계정만: 오늘 하루 고른 사람의 생일 테마를 모두에게 켠다(POST /api/v1/birthdays). 서버도 마스터인지 확인한다.
const API = import.meta.env.VITE_API_BASE_URL;

async function token() {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error("로그인이 필요합니다.");
  return data.session.access_token;
}

export function BirthdayPicker({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [people, setPeople] = useState<PersonOption[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open || people) return;
    void token()
      .then((t) => import("@/hr/lib/api").then(({ getPeople }) => getPeople(t)))
      .then((list) =>
        setPeople(list.map((p) => ({ id: p.notionPageId, name: p.name, photo: p.profileImageUrl, hint: `${p.cohort}기` }))),
      )
      .catch(() => setPeople([]));
  }, [open, people]);

  const save = async (notionPageId: string | null) => {
    setBusy(true);
    try {
      const res = await fetch(`${API}/api/v1/birthdays`, {
        method: "POST",
        headers: { Authorization: `Bearer ${await token()}`, "Content-Type": "application/json" },
        body: JSON.stringify({ notionPageId }),
      });
      const json = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      if (!res.ok) throw new Error(json?.error?.message ?? "저장하지 못했습니다.");
      await refreshBirthdays();
      if (notionPageId) chooseTheme("birthday");
      toast.success(notionPageId ? "오늘 하루 생일 테마를 켰습니다." : "지정한 생일 테마를 껐습니다.");
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[400px]">
        <DialogHeader>
          <DialogTitle>생일 테마 켜기</DialogTitle>
          <DialogDescription>고른 사람의 생일 테마가 오늘 하루 모두에게 켜져요.</DialogDescription>
        </DialogHeader>
        <PersonSelect people={people ?? []} loading={!people} value={picked} onChange={setPicked} />
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <Button disabled={busy} onClick={() => void save(null)}>
            지정 해제
          </Button>
          <Button type="primary" disabled={!picked || busy} onClick={() => void save(picked)}>
            켜기
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
