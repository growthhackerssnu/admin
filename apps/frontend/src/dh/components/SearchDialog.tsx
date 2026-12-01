import { useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AppButton as Button } from "@/components/ui/app-button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { SearchInput } from "../models/outreach";
import { Field } from "./Shared";

/** 체크박스 묶음. 값은 options 순서를 따른다. */
function CheckGroup({
  label,
  options,
  value,
  onChange,
  disabled,
}: {
  label: string;
  options: string[];
  value: string[];
  onChange: (value: string[]) => void;
  disabled: boolean;
}) {
  return (
    <div className="field" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="flex flex-wrap gap-4">
        {options.map((o) => (
          <label key={o} className="flex items-center gap-2">
            <Checkbox
              checked={value.includes(o)}
              disabled={disabled}
              onCheckedChange={(checked) =>
                onChange(
                  options.filter((x) =>
                    x === o ? checked === true : value.includes(x),
                  ),
                )
              }
            />
            {o}
          </label>
        ))}
      </div>
    </div>
  );
}

export function SearchDialog({
  fresh,
  startedAt,
  busy,
  onClose,
  onSearch,
}: {
  fresh: boolean;
  startedAt: string;
  busy: boolean;
  onClose: () => void;
  onSearch: (input: SearchInput) => Promise<boolean>;
}) {
  const [name, setName] = useState(""),
    [domains, setDomains] = useState(["교육", "커머스"]),
    [sources, setSources] = useState(["등록 소스 A"]);
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>새 기업 탐색</DialogTitle>
        </DialogHeader>
        <div className="stack">
          <Alert>
            <AlertTitle className="line-clamp-none">
              {fresh
                ? "PM 역할 시연 · 새 수주 차수 시작"
                : "현재 차수에 후보 추가"}
            </AlertTitle>
            <AlertDescription>
              {fresh
                ? "창을 연 시각을 시작점으로 저장합니다. 취소하면 차수를 만들지 않습니다."
                : "추가 탐색은 현재 차수의 시작 시점을 바꾸지 않습니다."}
            </AlertDescription>
          </Alert>
          {fresh && (
            <Field label="새 수주 차수 이름">
              <Input
                value={name}
                disabled={busy}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
          )}
          <CheckGroup
            label="선호 도메인"
            options={["교육", "커머스", "금융", "여행"]}
            value={domains}
            onChange={setDomains}
            disabled={busy}
          />
          <CheckGroup
            label="검색 소스"
            options={["등록 소스 A", "등록 소스 B"]}
            value={sources}
            onChange={setSources}
            disabled={busy}
          />
          <p className="meta">
            앱 우선 · 하드웨어/자율주행/신약개발 제외 · 실제 웹 검색 없이 샘플
            1개 추가
          </p>
        </div>
        <DialogFooter>
          <Button disabled={busy} onClick={onClose}>
            취소
          </Button>
          <Button
            type="primary"
            loading={busy}
            disabled={
              !domains.length || !sources.length || (fresh && !name.trim())
            }
            onClick={async () => {
              if (
                await onSearch({
                  newCycle: fresh,
                  name,
                  domains,
                  sources,
                  startedAt,
                })
              )
                onClose();
            }}
          >
            샘플 탐색 실행
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
