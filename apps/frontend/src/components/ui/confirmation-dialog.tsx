import { useCallback, useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "./alert-dialog";
import { Button } from "./button";
import { Spinner } from "./spinner";

/**
 * 앱 전체의 "정말 ~할까요?" 확인 창. iOS 알림처럼 가운데 작은 창에 버튼 두 개.
 * - 버튼에 붙일 때: <ConfirmDialog title=… onConfirm=…><Button>삭제</Button></ConfirmDialog>
 * - 코드에서 열 때: const { confirm, dialog } = useConfirmation(); await confirm({ … })
 * onConfirm이 비동기면 끝날 때까지 확인 버튼이 돌고 창을 닫을 수 없다. 실패(throw)하면 창이 열린 채로 남는다.
 */
export type ConfirmOptions = {
  title: ReactNode;
  description?: ReactNode;
  okText?: ReactNode;
  cancelText?: ReactNode;
  /** 지우기·버리기처럼 되돌릴 수 없는 일: 확인 버튼을 빨갛게. */
  danger?: boolean;
  onConfirm?: () => unknown;
  /** 네이티브 <dialog>(showModal) 안에서 열 때 그 dialog 요소. */
  container?: HTMLElement | null;
};

export function ConfirmDialog({
  children,
  open,
  onOpenChange,
  ...options
}: ConfirmOptions & {
  /** 누르면 창이 열리는 버튼. 없으면 open/onOpenChange로 연다. */
  children?: ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [innerOpen, setInnerOpen] = useState(false);
  const isOpen = open ?? innerOpen;
  const setOpen = onOpenChange ?? setInnerOpen;
  return (
    <AlertDialog open={isOpen} onOpenChange={setOpen}>
      {children && <AlertDialogTrigger asChild>{children}</AlertDialogTrigger>}
      <ConfirmContent {...options} onDone={() => setOpen(false)} />
    </AlertDialog>
  );
}

function ConfirmContent({
  title,
  description,
  okText = "확인",
  cancelText = "취소",
  danger,
  onConfirm,
  container,
  onDone,
}: ConfirmOptions & { onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <AlertDialogContent size="sm" container={container} onEscapeKeyDown={(e) => busy && e.preventDefault()}>
      <AlertDialogHeader>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        {description && <AlertDialogDescription>{description}</AlertDialogDescription>}
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={busy}>{cancelText}</AlertDialogCancel>
        <Button
          variant={danger ? "destructive" : "default"}
          disabled={busy}
          aria-busy={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onConfirm?.();
              onDone();
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy && <Spinner aria-hidden="true" />}
          {okText}
        </Button>
      </AlertDialogFooter>
    </AlertDialogContent>
  );
}

export function useConfirmation() {
  const [prompt, setPrompt] = useState<ConfirmOptions | null>(null);
  const resolve = useRef<((value: boolean) => void) | null>(null);
  useEffect(
    () => () => {
      resolve.current?.(false);
      resolve.current = null;
    },
    [],
  );
  /** confirm(설명, 제목?, 확인 글자?) 또는 confirm({ title, description, okText, danger, onConfirm }). 확인하면 true. */
  const confirm = useCallback(
    (input: string | ConfirmOptions, title = "변경 확인", okText = "계속") =>
      new Promise<boolean>((done) => {
        resolve.current?.(false);
        resolve.current = done;
        setPrompt(typeof input === "string" ? { title, description: input, okText } : input);
      }),
    [],
  );
  const finish = (value: boolean) => {
    resolve.current?.(value);
    resolve.current = null;
    setPrompt(null);
  };
  const dialog = (
    <AlertDialog open={Boolean(prompt)} onOpenChange={(open) => !open && finish(false)}>
      {prompt && <ConfirmContent {...prompt} onDone={() => finish(true)} />}
    </AlertDialog>
  );
  return { confirm, dialog };
}
