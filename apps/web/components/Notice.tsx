import type { ReactNode } from "react";

/** A message next to what it is about. Errors are announced to screen readers. */
export function Notice({ kind = "info", children, action }: { kind?: "info" | "warn" | "bad" | "ok"; children: ReactNode; action?: ReactNode }) {
  return (
    <div className={`notice notice-${kind}`} role={kind === "bad" ? "alert" : "status"}>
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}
