import type { Priority, Role, SlaState, TicketStatus } from "./types";

export const STATUS_LABEL: Record<TicketStatus, string> = {
  new: "New",
  open: "Open",
  assigned: "Assigned",
  in_progress: "In Progress",
  pending_customer: "Pending Customer",
  escalated: "Escalated",
  resolved: "Resolved",
  closed: "Closed",
  reopened: "Reopened",
};
export const STATUSES = Object.keys(STATUS_LABEL) as TicketStatus[];

export const PRIORITY_LABEL: Record<Priority, string> = {
  critical: "Critical",
  high: "High",
  medium: "Medium",
  low: "Low",
};
export const PRIORITIES: Priority[] = ["critical", "high", "medium", "low"];

export const ROLE_LABEL: Record<Role, string> = {
  super_admin: "Super Admin",
  customer_admin: "Customer Admin",
  support_agent: "Support Agent",
  customer_user: "Customer User",
};

export const SLA_LABEL: Record<SlaState, string> = {
  within_sla: "Within SLA",
  at_risk: "At Risk",
  breached: "Breached",
};

// All dates and times are shown in UTC, whatever the viewer's local timezone.
const dateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
const dateTimeFmt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

export function fmtDate(iso: string | null | undefined): string {
  return iso ? dateFmt.format(new Date(iso)) : "—";
}

export function fmtDateTime(iso: string | null | undefined): string {
  return iso ? `${dateTimeFmt.format(new Date(iso))} UTC` : "—";
}

export function fmtRelative(iso: string, now: number = Date.now()): string {
  const diff = new Date(iso).getTime() - now;
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["day", 86_400_000],
    ["hour", 3_600_000],
    ["minute", 60_000],
  ];
  for (const [unit, ms] of units) {
    if (abs >= ms) return rtf.format(Math.round(diff / ms), unit);
  }
  return "just now";
}

/** 90 -> "1h 30m", 4320 -> "3d" */
export function fmtMinutes(total: number | null | undefined): string {
  if (total === null || total === undefined) return "—";
  const m = Math.round(total);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const mm = m % 60;
  const parts = [];
  if (d) parts.push(`${d}d`);
  if (h) parts.push(`${h}h`);
  if (mm || parts.length === 0) parts.push(`${mm}m`);
  return parts.join(" ");
}

/** Countdown / overdue text for a due time. */
export function fmtCountdown(ms: number): string {
  const overdue = ms < 0;
  const mins = Math.floor(Math.abs(ms) / 60_000);
  const text = mins < 1 ? "<1m" : fmtMinutes(mins);
  return overdue ? `${text} overdue` : `${text} left`;
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function fmtNumber(n: number): string {
  return new Intl.NumberFormat(undefined, { notation: n >= 10_000 ? "compact" : "standard" }).format(n);
}

export function todayIso(offsetDays = 0): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10); // UTC calendar date
}

export const ALLOWED_EXTENSIONS =
  ".png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,.log,.csv,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip";
export const MAX_FILE_MB = 10;
export const MAX_FILES = 5;
