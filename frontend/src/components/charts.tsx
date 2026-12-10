"use client";

/**
 * Small dependency-free charts following the dataviz method:
 * single-series blue marks, <=24px bars with 4px rounded data-ends, hairline solid grid,
 * value labels at bar tips, per-mark hover/focus tooltips, and a table view for columns.
 */
import { AlertTriangle, CheckCircle2, OctagonAlert } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";

import { cn } from "@/components/ui";
import { fmtNumber, SLA_LABEL } from "@/lib/format";
import type { DailyCount, SlaState } from "@/lib/types";

export function StatTile({ label, value, sub, icon }: {
  label: string;
  value: number | string;
  sub?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="rounded-lg bg-white p-4 shadow-xs ring-1 ring-slate-200">
      <div className="flex items-center justify-between text-sm text-ink-2">
        <span>{label}</span>
        {icon}
      </div>
      <div className="mt-1 text-2xl font-semibold text-ink">{typeof value === "number" ? fmtNumber(value) : value}</div>
      {sub && <div className="mt-0.5 text-xs text-ink-2">{sub}</div>}
    </div>
  );
}

/** Ranked horizontal bars for one measure across categories. */
export function BarList({ rows, emptyText = "No data" }: {
  rows: { key: string; label: ReactNode; value: number; href?: string }[];
  emptyText?: string;
}) {
  const max = Math.max(0, ...rows.map((r) => r.value));
  if (rows.length === 0 || max === 0) return <p className="py-6 text-center text-sm text-ink-2">{emptyText}</p>;
  return (
    <ul className="space-y-2">
      {rows.map((r) => {
        const pct = (r.value / max) * 100;
        return (
          <li key={r.key} className="grid grid-cols-[minmax(6rem,9rem)_1fr] items-center gap-3 text-sm">
            <span className="truncate text-ink-2" title={typeof r.label === "string" ? r.label : undefined}>
              {r.label}
            </span>
            <div className="flex items-center gap-2" title={`${typeof r.label === "string" ? r.label : r.key}: ${r.value}`}>
              <div className="h-4 flex-1">
                {r.value > 0 && (
                  <div
                    className="chart-bar h-full rounded-r bg-chart-series"
                    style={{ width: `max(${pct}%, 4px)` }}
                  />
                )}
              </div>
              <span className="tabular w-10 shrink-0 text-right font-medium text-ink">{fmtNumber(r.value)}</span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Daily ticket volume: single-series column chart with hover tooltip and a table view. */
export function VolumeChart({ data }: { data: DailyCount[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);
  const max = Math.max(1, ...data.map((d) => d.count));
  const niceMax = max <= 4 ? 4 : Math.ceil(max / 4) * 4;
  const ticks = [0, niceMax / 2, niceMax];
  const total = data.reduce((s, d) => s + d.count, 0);
  const peak = data.reduce((best, d, i) => (d.count > data[best].count ? i : best), 0);
  const fmtDay = (iso: string) =>
    new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });

  return (
    <div>
      <div className="mb-2 flex items-center justify-between text-xs text-ink-2">
        <span>
          {fmtNumber(total)} tickets in the last {data.length} days
        </span>
        <button className="font-medium text-brand-700 hover:underline" onClick={() => setShowTable((v) => !v)}>
          {showTable ? "Show chart" : "Show table"}
        </button>
      </div>
      {showTable ? (
        <div className="max-h-64 overflow-y-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-ink-2">
                <th className="py-1 font-medium">Date</th>
                <th className="py-1 text-right font-medium">Tickets created</th>
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.date} className="border-t border-slate-100">
                  <td className="py-1">{fmtDay(d.date)}</td>
                  <td className="tabular py-1 text-right">{d.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="relative pl-8">
          {/* gridlines + y ticks */}
          <div className="absolute inset-y-0 left-0 right-0 bottom-5">
            {ticks.map((t) => (
              <div
                key={t}
                className="absolute right-0 left-8 border-t border-chart-grid"
                style={{ bottom: `${(t / niceMax) * 100}%` }}
              >
                <span className="tabular absolute -top-2 -left-8 w-6 text-right text-[10px] text-ink-2">{t}</span>
              </div>
            ))}
          </div>
          <div className="relative flex h-40 items-end gap-0.5 border-b border-chart-axis" onMouseLeave={() => setHover(null)}>
            {data.map((d, i) => (
              <button
                key={d.date}
                type="button"
                className="group relative flex h-full flex-1 items-end justify-center focus:outline-none"
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                aria-label={`${fmtDay(d.date)}: ${d.count} tickets`}
              >
                <span
                  className={cn(
                    "chart-bar block w-full max-w-6 rounded-t bg-chart-series transition-opacity",
                    hover !== null && hover !== i && "opacity-50",
                  )}
                  style={{ height: d.count ? `max(${(d.count / niceMax) * 100}%, 3px)` : 0 }}
                />
                {i === peak && d.count > 0 && hover === null && (
                  <span
                    className="tabular absolute text-[10px] font-medium text-ink"
                    style={{ bottom: `calc(${(d.count / niceMax) * 100}% + 2px)` }}
                  >
                    {d.count}
                  </span>
                )}
              </button>
            ))}
            {hover !== null && (
              <div
                className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full rounded bg-slate-900 px-2 py-1 text-xs whitespace-nowrap text-white"
                style={{ left: `${((hover + 0.5) / data.length) * 100}%` }}
              >
                {fmtDay(data[hover].date)} · <span className="tabular font-semibold">{data[hover].count}</span> tickets
              </div>
            )}
          </div>
          <div className="mt-1 flex justify-between text-[10px] text-ink-2">
            <span>{fmtDay(data[0].date)}</span>
            <span>{fmtDay(data[data.length - 1].date)}</span>
          </div>
        </div>
      )}
    </div>
  );
}

const SLA_TILE: Record<SlaState, { Icon: typeof CheckCircle2; color: string }> = {
  within_sla: { Icon: CheckCircle2, color: "text-status-good" },
  at_risk: { Icon: AlertTriangle, color: "text-status-warning" },
  breached: { Icon: OctagonAlert, color: "text-status-critical" },
};

/** Active-ticket SLA state counts: status colour + icon + label, never colour alone. */
export function SlaSummary({ counts, hrefFor }: { counts: Record<string, number>; hrefFor?: (s: SlaState) => string }) {
  const states: SlaState[] = ["within_sla", "at_risk", "breached"];
  return (
    <div className="grid grid-cols-3 gap-3">
      {states.map((s) => {
        const { Icon, color } = SLA_TILE[s];
        const body = (
          <>
            <div className="flex items-center gap-1.5 text-xs text-ink-2">
              <Icon className={cn("size-4", color)} aria-hidden />
              {SLA_LABEL[s]}
            </div>
            <div className="tabular mt-1 text-xl font-semibold text-ink">{counts[s] ?? 0}</div>
          </>
        );
        return hrefFor ? (
          <Link key={s} href={hrefFor(s)} className="rounded-md p-3 ring-1 ring-slate-200 hover:bg-slate-50">
            {body}
          </Link>
        ) : (
          <div key={s} className="rounded-md p-3 ring-1 ring-slate-200">
            {body}
          </div>
        );
      })}
    </div>
  );
}
