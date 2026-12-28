import { lazy, Suspense, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import type { ApprovalRequest } from "@/lib/ai/tools/types";

const DiffView = lazy(() => import("./DiffView"));

interface ToolApprovalCardProps {
  request: ApprovalRequest;
  onDecide: (approved: boolean) => void;
}

const APPROVE_LABEL: Record<ApprovalRequest["kind"], string> = {
  read: "Allow",
  search: "Allow",
  edit: "Apply change",
  create: "Create note",
};

// Everything the assistant wants to do to a note stops here first. All of it
// is shown as plain text, including the assistant's own explanation.
export default function ToolApprovalCard({
  request,
  onDecide,
}: ToolApprovalCardProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<"changes" | "text">("changes");
  const isEdit = request.kind === "edit";
  const hasPreview = request.after !== undefined;

  useEffect(() => {
    ref.current?.scrollIntoView?.({ block: "nearest" });
    ref.current?.focus();
  }, [request.id]);

  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="group"
      aria-label="Approval needed"
      className="space-y-3 rounded-lg border border-amber-500/50 bg-amber-500/5 p-3 outline-none"
    >
      <div className="space-y-1">
        <p className="text-sm font-medium">{request.title}</p>
        {request.location && (
          <p className="text-xs text-muted-foreground">{request.location}</p>
        )}
        {request.summary && (
          <p className="text-xs text-muted-foreground">
            The assistant says: {request.summary}
          </p>
        )}
      </div>

      {hasPreview && (
        <div className="space-y-2">
          {isEdit && (
            <div className="flex gap-1" role="tablist">
              {(["changes", "text"] as const).map((v) => (
                <Button
                  key={v}
                  size="sm"
                  variant={view === v ? "secondary" : "ghost"}
                  role="tab"
                  aria-selected={view === v}
                  onClick={() => setView(v)}
                >
                  {v === "changes" ? "Changes" : "New text"}
                </Button>
              ))}
            </div>
          )}
          <div className="max-h-64 overflow-y-auto themed-scrollbar rounded-md border bg-background p-2">
            {isEdit && view === "changes" ? (
              <Suspense fallback={null}>
                <DiffView
                  before={request.before ?? ""}
                  after={request.after ?? ""}
                />
              </Suspense>
            ) : (
              <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed">
                {request.after}
              </pre>
            )}
          </div>
        </div>
      )}

      {request.notices?.map((notice) => (
        <p key={notice} className="text-xs text-amber-600">
          {notice}
        </p>
      ))}

      <div className="flex justify-end gap-2">
        <Button size="sm" variant="outline" onClick={() => onDecide(false)}>
          Deny
        </Button>
        <Button size="sm" onClick={() => onDecide(true)}>
          {APPROVE_LABEL[request.kind]}
        </Button>
      </div>
    </div>
  );
}
