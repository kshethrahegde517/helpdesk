"use client";

import { AlertTriangle, CheckCircle2, Clock, OctagonAlert, PauseCircle } from "lucide-react";
import { useEffect, useState } from "react";

import { Badge } from "@/components/ui";
import { fmtCountdown, PRIORITY_LABEL, SLA_LABEL, STATUS_LABEL } from "@/lib/format";
import type { Priority, SlaInfo, SlaState, TicketStatus } from "@/lib/types";

const STATUS_STYLE: Record<TicketStatus, string> = {
  new: "bg-sky-50 text-sky-800 ring-sky-200",
  open: "bg-blue-50 text-blue-800 ring-blue-200",
  assigned: "bg-indigo-50 text-indigo-800 ring-indigo-200",
  in_progress: "bg-violet-50 text-violet-800 ring-violet-200",
  pending_customer: "bg-amber-50 text-amber-900 ring-amber-200",
  escalated: "bg-rose-50 text-rose-800 ring-rose-200",
  resolved: "bg-green-50 text-green-800 ring-green-200",
  closed: "bg-slate-100 text-slate-700 ring-slate-300",
  reopened: "bg-orange-50 text-orange-800 ring-orange-200",
};

export function StatusBadge({ status }: { status: TicketStatus }) {
  return <Badge className={STATUS_STYLE[status]}>{STATUS_LABEL[status]}</Badge>;
}

const PRIORITY_STYLE: Record<Priority, string> = {
  critical: "bg-red-600 text-white ring-red-600",
  high: "bg-orange-50 text-orange-800 ring-orange-300",
  medium: "bg-slate-50 text-slate-700 ring-slate-300",
  low: "bg-white text-slate-500 ring-slate-200",
};

export function PriorityBadge({ priority }: { priority: Priority }) {
  return <Badge className={PRIORITY_STYLE[priority]}>{PRIORITY_LABEL[priority]}</Badge>;
}

/** SLA state: status colour always paired with an icon and a text label. */
const SLA_STYLE: Record<SlaState, { cls: string; Icon: typeof CheckCircle2 }> = {
  within_sla: { cls: "bg-green-50 text-green-800 ring-green-200", Icon: CheckCircle2 },
  at_risk: { cls: "bg-amber-50 text-amber-900 ring-amber-300", Icon: AlertTriangle },
  breached: { cls: "bg-red-50 text-red-800 ring-red-200", Icon: OctagonAlert },
};

export function SlaBadge({ state, title }: { state: SlaState; title?: string }) {
  const { cls, Icon } = SLA_STYLE[state];
  return (
    <Badge className={cls} title={title}>
      <Icon className="size-3" aria-hidden />
      {SLA_LABEL[state]}
    </Badge>
  );
}

function useNow(intervalMs = 30_000, offsetMs = 0) {
  const [now, setNow] = useState(() => Date.now() + offsetMs);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() + offsetMs), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs, offsetMs]);
  return now;
}

/** Live SLA timer for one clock (first response or resolution). */
export function SlaClock({
  label,
  state,
  dueAt,
  completed,
  completedAt,
  paused,
  targetMinutes,
}: {
  label: string;
  state: SlaState;
  dueAt: string;
  completed: boolean;
  completedAt?: string | null;
  paused?: boolean;
  targetMinutes: number;
}) {
  const now = useNow(15_000);
  const due = new Date(dueAt).getTime();
  let detail: string;
  if (completed) {
    detail = state === "breached" ? "Completed after target" : "Completed within target";
  } else if (paused) {
    detail = "Paused while pending customer";
  } else {
    detail = fmtCountdown(due - now);
  }
  return (
    <div className="rounded-md p-3 ring-1 ring-slate-200">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-600">{label}</span>
        <SlaBadge state={state} />
      </div>
      <div className="mt-1.5 flex items-center gap-1.5 text-sm font-semibold text-slate-900">
        {paused && !completed ? (
          <PauseCircle className="size-4 text-slate-500" aria-hidden />
        ) : (
          <Clock className="size-4 text-slate-500" aria-hidden />
        )}
        <span className="tabular">{detail}</span>
      </div>
      <p className="mt-1 text-xs text-slate-500">
        Target {Math.round(targetMinutes / 60) >= 1 ? `${+(targetMinutes / 60).toFixed(1)}h` : `${targetMinutes}m`}
        {" · "}
        {completed && completedAt
          ? `done ${new Date(completedAt).toLocaleString()}`
          : `due ${new Date(due).toLocaleString()}`}
      </p>
    </div>
  );
}

export function SlaCell({ sla }: { sla: SlaInfo }) {
  const now = useNow(60_000);
  let hint = "";
  if (!sla.response_completed) hint = `Response ${fmtCountdown(new Date(sla.response_due_at).getTime() - now)}`;
  else if (!sla.resolution_completed)
    hint = sla.paused ? "Paused" : `Resolve ${fmtCountdown(new Date(sla.resolution_due_at).getTime() - now)}`;
  return (
    <div className="flex flex-col items-start gap-0.5">
      <SlaBadge state={sla.state} />
      {hint && <span className="tabular text-xs text-slate-500">{hint}</span>}
    </div>
  );
}
