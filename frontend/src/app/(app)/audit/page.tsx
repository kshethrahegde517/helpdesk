"use client";

import { useState } from "react";

import { RequireRole } from "@/components/AppShell";
import { Alert, Card, EmptyState, Input, PageHeader, Pagination, Select, Spinner, Table, Td, Th } from "@/components/ui";
import { useUser } from "@/lib/auth";
import { fmtDateTime } from "@/lib/format";
import type { AuditEntry, Page, Tenant } from "@/lib/types";
import { useApi } from "@/lib/useApi";

const ENTITY_TYPES = ["user", "tenant", "support_level", "module", "category", "sla_policy"];

export default function AuditPage() {
  return (
    <RequireRole roles={["super_admin", "customer_admin"]}>
      <Audit />
    </RequireRole>
  );
}

function summarize(details: Record<string, unknown>): string {
  return Object.entries(details)
    .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
    .join("; ");
}

function Audit() {
  const user = useUser();
  const isSuper = user.role === "super_admin";
  const [entity, setEntity] = useState("");
  const [tenantId, setTenantId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const tenants = useApi<Page<Tenant>>(isSuper ? "/tenants" : null, { page_size: 100 });
  const tenantName = (id: number | null) => (id === null ? "Platform" : tenants.data?.items.find((t) => t.id === id)?.name ?? `#${id}`);
  const { data, error, loading } = useApi<Page<AuditEntry>>("/audit-logs", {
    entity_type: entity, tenant_id: tenantId, date_from: from, date_to: to, page, page_size: 50,
  });

  return (
    <>
      <PageHeader title="Audit log" description="Administrative changes and sign-in events. Ticket changes are recorded in each ticket's activity history." />
      <Card bodyClassName="p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
          <Select value={entity} onChange={(e) => { setEntity(e.target.value); setPage(1); }} className="w-44" aria-label="Entity">
            <option value="">All entities</option>
            {ENTITY_TYPES.map((t) => <option key={t} value={t}>{t.replace("_", " ")}</option>)}
          </Select>
          {isSuper && (
            <Select value={tenantId} onChange={(e) => { setTenantId(e.target.value); setPage(1); }} className="w-52" aria-label="Company">
              <option value="">All companies & platform</option>
              {tenants.data?.items.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </Select>
          )}
          <label className="flex items-center gap-1 text-sm text-slate-600">From
            <Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} className="w-40" /></label>
          <label className="flex items-center gap-1 text-sm text-slate-600">to
            <Input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} className="w-40" /></label>
        </div>
        {error && <div className="p-3"><Alert>{error}</Alert></div>}
        {loading && !data ? <Spinner /> : data && data.items.length === 0 ? <EmptyState title="No entries" /> : data && (
          <>
            <Table>
              <thead className="bg-slate-50">
                <tr><Th>Time</Th>{isSuper && <Th>Company</Th>}<Th>Actor</Th><Th>Action</Th><Th>Entity</Th><Th>Details</Th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((a) => (
                  <tr key={a.id}>
                    <Td className="text-xs whitespace-nowrap">{fmtDateTime(a.created_at)}</Td>
                    {isSuper && <Td className="text-xs">{tenantName(a.tenant_id)}</Td>}
                    <Td className="text-xs">{a.actor_name ?? "System"}</Td>
                    <Td className="text-xs">{a.action.replace(/_/g, " ")}</Td>
                    <Td className="text-xs">{a.entity_type.replace("_", " ")}{a.entity_id ? ` #${a.entity_id}` : ""}</Td>
                    <Td className="max-w-md truncate font-mono text-xs text-slate-500" >
                      <span title={summarize(a.details)}>{summarize(a.details) || "—"}</span>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={page} pageSize={50} total={data.total} onPage={setPage} />
          </>
        )}
      </Card>
    </>
  );
}
