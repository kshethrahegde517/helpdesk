"use client";

import { Download } from "lucide-react";
import { useState } from "react";

import { RequireRole } from "@/components/AppShell";
import { BarList, SlaSummary, StatTile } from "@/components/charts";
import { Alert, Button, Card, Input, PageHeader, Select, Spinner, Table, Td, Th, useToast } from "@/components/ui";
import { downloadFile, errorMessage } from "@/lib/api";
import { useUser } from "@/lib/auth";
import { fmtMinutes, PRIORITIES, PRIORITY_LABEL, STATUSES, STATUS_LABEL, todayIso } from "@/lib/format";
import type { Page, Report, Tenant } from "@/lib/types";
import { useApi } from "@/lib/useApi";

type Preset = "7" | "30" | "90" | "all" | "custom";

export default function ReportsPage() {
  return (
    <RequireRole roles={["super_admin", "customer_admin"]}>
      <Reports />
    </RequireRole>
  );
}

function Reports() {
  const user = useUser();
  const toast = useToast();
  const [preset, setPreset] = useState<Preset>("30");
  const [from, setFrom] = useState(todayIso(-29));
  const [to, setTo] = useState(todayIso());
  const [tenantId, setTenantId] = useState("");
  const isSuper = user.role === "super_admin";
  const tenants = useApi<Page<Tenant>>(isSuper ? "/tenants" : null, { page_size: 100 });

  const range = preset === "all" ? {} : preset === "custom" ? { date_from: from, date_to: to } : { date_from: todayIso(-(Number(preset) - 1)), date_to: todayIso() };
  const query = { ...range, tenant_id: tenantId || undefined };
  const { data, error, loading } = useApi<Report>("/reports", query);

  const exportCsv = (kind: string) =>
    downloadFile(`/reports/export/${kind}`, query).catch((e) => toast("error", errorMessage(e)));
  const exportBtn = (kind: string) => (
    <Button size="sm" variant="ghost" icon={<Download className="size-3.5" />} onClick={() => void exportCsv(kind)}>CSV</Button>
  );
  const pct = (v: number | null) => (v === null ? "—" : `${v}%`);

  return (
    <>
      <PageHeader title="Reports" description="Tickets by status, priority, module, agent and SLA performance, for tickets created in the selected period." />
      {/* One filter row scopes every report below */}
      <div className="mb-6 flex flex-wrap items-center gap-2 rounded-lg bg-white p-3 ring-1 ring-slate-200">
        <Select value={preset} onChange={(e) => setPreset(e.target.value as Preset)} className="w-44" aria-label="Period">
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
          <option value="90">Last 90 days</option>
          <option value="all">All time</option>
          <option value="custom">Custom range</option>
        </Select>
        {preset === "custom" && (
          <>
            <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="w-40" aria-label="From" />
            <span className="text-sm text-slate-500">to</span>
            <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="w-40" aria-label="To" />
          </>
        )}
        {isSuper && (
          <Select value={tenantId} onChange={(e) => setTenantId(e.target.value)} className="w-56" aria-label="Company">
            <option value="">All companies</option>
            {tenants.data?.items.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
        )}
        {loading && data && <span className="text-xs text-slate-500">Updating…</span>}
      </div>

      {error && <Alert>{error}</Alert>}
      {!data ? !error && <Spinner /> : (
        <div className={`space-y-6 ${loading ? "opacity-70" : ""}`}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile label="Tickets created" value={data.total} />
            <StatTile label="First-response compliance" value={pct(data.sla.response_compliance_pct)}
              sub={`${data.sla.response_met} met · ${data.sla.response_breached} breached`} />
            <StatTile label="Resolution compliance" value={pct(data.sla.resolution_compliance_pct)}
              sub={`${data.sla.resolution_met} met · ${data.sla.resolution_breached} breached`} />
            <StatTile label="Avg. first response" value={fmtMinutes(data.sla.avg_first_response_minutes)}
              sub={`Avg. resolution ${fmtMinutes(data.sla.avg_resolution_minutes)}`} />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Tickets by status" actions={exportBtn("status")}>
              <BarList rows={STATUSES.map((s) => ({ key: s, label: STATUS_LABEL[s], value: data.by_status[s] ?? 0 }))} />
            </Card>
            <Card title="Tickets by priority" actions={exportBtn("priority")}>
              <BarList rows={PRIORITIES.map((p) => ({ key: p, label: PRIORITY_LABEL[p], value: data.by_priority[p] ?? 0 }))} />
            </Card>
            <Card title="Tickets by module" actions={exportBtn("module")}>
              <BarList rows={data.by_module.map((m) => ({ key: String(m.id), label: m.name, value: m.count }))} />
            </Card>
            <Card title="SLA state of tickets still open">
              <SlaSummary counts={data.sla_current} />
            </Card>
          </div>

          <Card title="Tickets by agent" bodyClassName="p-0" actions={exportBtn("agent")}>
            {data.by_agent.length === 0 ? <p className="p-4 text-sm text-slate-500">No tickets in this period.</p> : (
              <Table>
                <thead className="bg-slate-50">
                  <tr><Th>Agent (current assignee)</Th><Th className="text-right">Assigned</Th><Th className="text-right">Open</Th>
                    <Th className="text-right">Resolved</Th><Th className="text-right">Avg. resolution</Th><Th className="text-right">SLA breached</Th></tr>
                </thead>
                <tbody className="tabular divide-y divide-slate-100">
                  {data.by_agent.map((a) => (
                    <tr key={a.id ?? "none"}>
                      <Td className={a.id === null ? "text-slate-500 italic" : "font-medium text-slate-900"}>{a.name}</Td>
                      <Td className="text-right">{a.assigned}</Td>
                      <Td className="text-right">{a.active}</Td>
                      <Td className="text-right">{a.resolved ?? "—"}</Td>
                      <Td className="text-right">{fmtMinutes(a.avg_resolution_minutes)}</Td>
                      <Td className="text-right">{a.sla_breached ?? "—"}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>

          <Card title="SLA performance by priority" bodyClassName="p-0" actions={exportBtn("sla")}>
            <Table>
              <thead className="bg-slate-50">
                <tr><Th>Priority</Th><Th className="text-right">Tickets</Th><Th className="text-right">Response met</Th>
                  <Th className="text-right">Response breached</Th><Th className="text-right">Response compliance</Th>
                  <Th className="text-right">Resolution met</Th><Th className="text-right">Resolution breached</Th>
                  <Th className="text-right">Resolution compliance</Th><Th className="text-right">Avg. response</Th><Th className="text-right">Avg. resolution</Th></tr>
              </thead>
              <tbody className="tabular divide-y divide-slate-100">
                {[...data.sla.by_priority, { ...data.sla, priority: "all" as const }].map((r) => (
                  <tr key={r.priority} className={r.priority === "all" ? "bg-slate-50 font-medium" : ""}>
                    <Td>{r.priority === "all" ? "All priorities" : PRIORITY_LABEL[r.priority]}</Td>
                    <Td className="text-right">{r.total}</Td>
                    <Td className="text-right">{r.response_met}</Td>
                    <Td className="text-right">{r.response_breached}</Td>
                    <Td className="text-right">{pct(r.response_compliance_pct)}</Td>
                    <Td className="text-right">{r.resolution_met}</Td>
                    <Td className="text-right">{r.resolution_breached}</Td>
                    <Td className="text-right">{pct(r.resolution_compliance_pct)}</Td>
                    <Td className="text-right">{fmtMinutes(r.avg_first_response_minutes)}</Td>
                    <Td className="text-right">{fmtMinutes(r.avg_resolution_minutes)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">
              Compliance = met ÷ (met + breached). Tickets whose clock is still running within target are not counted yet.
            </p>
          </Card>
        </div>
      )}
    </>
  );
}
