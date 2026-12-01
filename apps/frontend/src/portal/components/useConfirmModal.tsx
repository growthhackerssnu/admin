import { useState, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

export type ConfirmOptions = {
  title: ReactNode;
  content?: ReactNode;
  okText: string;
  danger?: boolean;
  /** 확인을 누르면 부른다. 끝날 때까지 확인 버튼이 돌고, 실패(throw)하면 창이 열린 채로 남는다. */
  onOk: () => unknown;
};

/** 관리자 화면의 "정말 ~할까요?" 확인 창. confirm(options)로 열고, dialog를 화면에 그려 둔다. */
export function useConfirmModal() {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const [running, setRunning] = useState(false);
  const dialog = (
    <AlertDialog
      open={Boolean(options)}
      onOpenChange={(open) => {
        if (!open && !running) setOptions(null);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{options?.title}</AlertDialogTitle>
          {options?.content && <AlertDialogDescription>{options.content}</AlertDialogDescription>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={running}>취소</AlertDialogCancel>
          <Button
            variant={options?.danger ? "destructive" : "default"}
            disabled={running}
            onClick={async () => {
              if (!options) return;
              setRunning(true);
              try {
                await options.onOk();
                setOptions(null);
              } finally {
                setRunning(false);
              }
            }}
          >
            {running && <Spinner aria-hidden="true" />}
            {options?.okText}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return { confirm: setOptions, dialog };
}
