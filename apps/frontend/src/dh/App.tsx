import { CircleAlertIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { AppButton as Button } from "@/components/ui/app-button";
import { AppTag as Tag } from "@/components/ui/app-tag";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import type { OutreachRepository } from "./services/outreachRepository";
import type { Scenario } from "./models/outreach";
import { useWorkspace } from "./hooks/useWorkspace";
import { CompanyList } from "./pages/CompanyList";
import { CompanyDetail } from "./pages/CompanyDetail";
import { History, Status } from "./components/Shared";
import { SearchDialog } from "./components/SearchDialog";
export default function App({
  repository,
  scenario,
  onScenario,
}: {
  repository: OutreachRepository;
  scenario: Scenario;
  onScenario: (value: Scenario) => void;
}) {
  const controller = useWorkspace(repository);
  const { data, loading, busy, error, templates } = controller;
  const [selected, setSelected] = useState<string>(),
    [detail, setDetail] = useState(false),
    [panel, setPanel] = useState(false),
    [settings, setSettings] = useState(false);
  const [search, setSearch] = useState<{ fresh: boolean; startedAt: string }>();
  const dirty = useRef(false);
  const scroll = useRef(0);
  // antd modal.confirm 대응: onOk가 끝날 때까지 확인 버튼을 로딩으로 두고, 성공하면 닫는다.
  const [prompt, setPrompt] = useState<{
    title: string;
    content: string;
    okText: string;
    cancelText: string;
    danger?: boolean;
    onOk: () => void | Promise<void>;
  }>();
  const [prompting, setPrompting] = useState(false);
  async function confirmPrompt() {
    if (!prompt) return;
    setPrompting(true);
    try {
      await prompt.onOk();
      setPrompt(undefined);
    } finally {
      setPrompting(false);
    }
  }
  useEffect(() => {
    if (error) toast.error(error, { duration: 6000 });
  }, [error]);
  const onDirtyChange = useCallback((value: boolean) => {
    dirty.current = value;
  }, []);
  function guard(fn: () => void) {
    if (busy) return;
    if (dirty.current)
      setPrompt({
        title: "저장하지 않은 변경을 버릴까요?",
        content: "현재 입력은 저장되지 않았습니다.",
        okText: "변경 버리기",
        cancelText: "계속 편집",
        onOk: () => {
          dirty.current = false;
          fn();
        },
      });
    else fn();
  }
  const c = data?.companies.find((x) => x.id === selected);
  const cycle = data?.cycles.at(-1);
  return (
    <>
      <a className="skip-link" href="#main">
        본문으로 이동
      </a>
      <header className="row">
        <div className="brand">
          대협 어드민 <span className="meta">GROWTHHACKERS</span>
        </div>
        <div className="row">
          <Tag>개발용 샘플 · 실제 발송 없음</Tag>
          <Button onClick={() => setSettings(true)}>운영·개발 설정</Button>
          <span>재욱 (샘플)</span>
        </div>
      </header>
      <main id="main">
        {error && (
          <Alert className="feedback" variant="destructive">
            <CircleAlertIcon />
            <AlertTitle className="line-clamp-none">{error}</AlertTitle>
            <AlertDescription>
              실패한 저장은 반영되지 않았습니다. 입력을 보존한 채 다시 시도할 수
              있습니다.
              <Button
                disabled={busy}
                onClick={() => guard(() => void controller.reload())}
              >
                다시 불러오기
              </Button>
            </AlertDescription>
          </Alert>
        )}{" "}
        {loading ? (
          <div className="stack" role="status" aria-label="불러오는 중">
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="h-4 w-full" />
            ))}
          </div>
        ) : data && cycle && templates ? (
          <fieldset disabled={busy} aria-busy={busy}>
            {detail && c && (
              <CompanyDetail
                key={c.id}
                company={c}
                cycle={cycle}
                templates={templates}
                busy={busy}
                onDirtyChange={onDirtyChange}
                guard={guard}
                onBack={() =>
                  guard(() => {
                    setDetail(false);
                    setTimeout(() => window.scrollTo(0, scroll.current), 0);
                  })
                }
                execute={async (command) => {
                  const ok = await controller.execute(c.id, c.version, command);
                  if (ok) toast.success("저장했습니다.");
                  return ok;
                }}
              />
            )}
            <div hidden={detail && !!c}>
              <CompanyList
                companies={data.companies}
                cycle={cycle}
                onOpen={(item) => {
                  setSelected(item.id);
                  setPanel(true);
                }}
                onSearch={(fresh) =>
                  setSearch({ fresh, startedAt: new Date().toISOString() })
                }
              />
            </div>
          </fieldset>
        ) : (
          !error && (
            <Alert>
              <AlertTitle>표시할 데이터가 없습니다.</AlertTitle>
            </Alert>
          )
        )}
      </main>
      <Sheet open={panel} onOpenChange={setPanel}>
        <SheetContent
          className="w-full sm:max-w-[480px]"
          aria-describedby={undefined}
        >
          <SheetHeader>
            <SheetTitle>기업 요약</SheetTitle>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto px-4">
            {c && cycle && (
              <div className="stack">
                <h1>{c.name}</h1>
                <p className="muted">{c.product}</p>
                <div>
                  <Tag>{c.route}</Tag>
                  <Status company={c} cycleId={cycle.id} />
                </div>
                <p>{c.reason}</p>
                <History company={c} />
              </div>
            )}
          </div>
          <SheetFooter>
            <Button
              type="primary"
              block
              onClick={() => {
                scroll.current = window.scrollY;
                setPanel(false);
                setDetail(true);
                window.scrollTo(0, 0);
              }}
            >
              전체 상세 열기 →
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
      {search && (
        <SearchDialog
          {...search}
          busy={busy}
          onClose={() => setSearch(undefined)}
          onSearch={controller.search}
        />
      )}
      <Dialog open={settings} onOpenChange={setSettings}>
        <DialogContent aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>운영·개발 설정</DialogTitle>
          </DialogHeader>
          <div className="stack">
            <Alert>
              <AlertTitle className="line-clamp-none">
                샘플 모드만 제공됩니다. 인증·실제 발송·백엔드는 미연결입니다.
              </AlertTitle>
            </Alert>
            <p>
              현재 차수: {cycle?.name || "불러오기 전"}
              <br />
              시작:{" "}
              {cycle?.startedAt
                ? new Date(cycle.startedAt).toLocaleString("ko-KR")
                : "미기록"}
            </p>
            <p>
              동일 차수 무응답 기업 추가 컨택 금지
              <br />
              지정 템플릿: 모든 경로 미연결
              <br />
              수주 확정·Notion 연결: 미정
            </p>
            <label>
              개발 시나리오
              <Select
                value={scenario}
                disabled={busy}
                onValueChange={(v) =>
                  guard(() => {
                    setDetail(false);
                    setPanel(false);
                    setSelected(undefined);
                    setSearch(undefined);
                    onScenario(v as Scenario);
                  })
                }
              >
                <SelectTrigger className="w-full" aria-label="개발 시나리오">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[
                    ["normal", "정상"],
                    ["slow", "느린 요청"],
                    ["empty", "빈 목록"],
                    ["read-error", "조회 실패"],
                    ["save-error", "저장 실패"],
                    ["forbidden", "권한 없음"],
                  ].map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <Button
              danger
              disabled={busy}
              onClick={() =>
                setPrompt({
                  danger: true,
                  title: "개발용 데이터를 초기화할까요?",
                  content:
                    "이 프론트의 샘플 편집과 발송 기록만 초기화합니다. 기존 목업 저장 데이터는 그대로 남습니다.",
                  okText: "초기화",
                  cancelText: "취소",
                  onOk: async () => {
                    if (await controller.reset()) {
                      setSelected(undefined);
                      setDetail(false);
                      setPanel(false);
                      setSettings(false);
                    }
                  },
                })
              }
            >
              샘플 데이터 초기화
            </Button>
          </div>
          <DialogFooter>
            <Button onClick={() => setSettings(false)}>닫기</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={!!prompt}
        onOpenChange={(open) => !open && !prompting && setPrompt(undefined)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{prompt?.title}</AlertDialogTitle>
            <AlertDialogDescription>{prompt?.content}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={prompting}>
              {prompt?.cancelText}
            </AlertDialogCancel>
            <Button
              type="primary"
              danger={prompt?.danger}
              loading={prompting}
              onClick={() => void confirmPrompt()}
            >
              {prompt?.okText}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
