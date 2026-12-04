import type { CSSProperties, ReactNode } from "react";
import { WorkspaceStatus, type WorkspaceTone } from "./workspace-status";
const tones: Record<string, WorkspaceTone> = {
  green: "success",
  success: "success",
  red: "danger",
  error: "danger",
  gold: "warning",
  orange: "warning",
  warning: "warning",
  blue: "info",
  processing: "info",
  strong: "strong",
};
export type AppTagProps = {
  color?: string;
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
};
export function AppTag({ color, children, className, style }: AppTagProps) {
  return (
    <WorkspaceStatus
      tone={tones[color ?? ""] ?? "neutral"}
      className={className}
      style={style}
    >
      {children}
    </WorkspaceStatus>
  );
}
