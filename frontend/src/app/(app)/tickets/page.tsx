"use client";

import { Plus, RotateCcw, Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { PriorityBadge, SlaCell, StatusBadge } from "@/components/badges";
import { RequireRole } from "@/components/AppShell";
import { Alert, Button, Card, EmptyState, Input, PageHeader, Pagination, Select, Spinner, Table, Td, Th } from "@/components/ui";
import { useUser } from "@/lib/auth";
import { fmtDateTime, PRIORITIES, PRIORITY_LABEL, SLA_LABEL, STATUS_LABEL, STATUSES } from "@/lib/format";
import type { CatalogNode, Page, SlaState, TicketListItem, User } from "@/lib/types";
import { useApi } from "@/lib/useApi";

export default function TicketsPage() {
  return (
    <RequireRole roles={["customer_admin", "support_agent", "customer_user"]}>
      <Suspense fallback={<Spinner />}>
        <TicketList />
      </Suspense>
    </RequireRole>
  );
}

const FILTER_KEYS = [
  "q", "status", "priority", "module_id", "category_id", "assigned_to_id", "unassigned", "escalated", "sla_state",
  "active_only", "created_from", "created_to", "sort", "order", "page",
] as const;

function TicketList() {
  const user = useUser();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const get = (k: string) => params.get(k) ?? "";
  const [q, setQ] = useState(get("q"));
  const support = user.role !== "customer_user";

  const setParams = (patch: Record<string, string>, resetPage = true) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (resetPage && !("page" in patch)) next.delete("page");
    router.replace(`${pathname}?${next.toString()}`);
  };

  const query: Record<string, string | number> = { page_size: 20 };
  for (const k of FILTER_KEYS) if (get(k)) query[k] = get(k);
  const page = Number(get("page") || 1);

  const { data, error, loading } = useApi<Page<TicketListItem>>("/tickets", query);
  const modules = useApi<CatalogNode[]>("/catalog/modules");
  const categories = useApi<CatalogNode[]>("/catalog/categories");
  const agents = useApi<User[]>(support ? "/users/agents" : null);

  // Agent quick views
  const view = get("assigned_to_id") === String(user.id) ? "mine" : get("unassigned") === "true" ? "queue" : "all";
  const hasFilters = FILTER_KEYS.some((k) => k !== "page" && k !== "sort" && k !== "order" && get(k));

  return (
    <>
      <PageHeader
        title={user.role === "customer_user" ? "My tickets" : "Tickets"}
        description={user.role === "support_agent" ? "Tickets assigned to you and the unassigned queue for your support level." : undefined}
        actions={user.role !== "support_agent" && (
          <Link href="/tickets/new"><Button icon={<Plus className="size-4" />}>New ticket</Button></Link>
        )}
      />
      {support && (
        <div className="mb-3 flex flex-wrap gap-2">
          {([
            ["all", "All", { assigned_to_id: "", unassigned: "" }],
            ["mine", "Assigned to me", { assigned_to_id: String(user.id), unassigned: "" }],
            ["queue", "Unassigned", { assigned_to_id: "", unassigned: "true" }],
          ] as const).map(([key, label, patch]) => (
            <Button key={key} size="sm" variant={view === key ? "primary" : "secondary"} onClick={() => setParams(patch)}>{label}</Button>
          ))}
        </div>
      )}
      <Card bodyClassName="p-0">
        <div className="space-y-2 border-b border-slate-100 p-3">
          <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); setParams({ q }); }}>
            <Input placeholder="Search ID, subject or description" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-sm" />
            <Button type="submit" variant="secondary" icon={<Search className="size-4" />}>Search</Button>
            {hasFilters && (
              <Button variant="ghost" icon={<RotateCcw className="size-4" />} onClick={() => { setQ(""); router.replace(pathname); }}>
                Clear filters
              </Button>
            )}
          </form>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
            <Select aria-label="Status" value={get("status")} onChange={(e) => setParams({ status: e.target.value })}>
              <option value="">Any status</option>
              {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </Select>
            <Select aria-label="Priority" value={get("priority")} onChange={(e) => setParams({ priority: e.target.value })}>
              <option value="">Any priority</option>
              {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
            </Select>
            <Select aria-label="Module" value={get("module_id")} onChange={(e) => setParams({ module_id: e.target.value })}>
              <option value="">Any module</option>
              {modules.data?.map((m) => (
                <optgroup key={m.id} label={m.name}>
                  <option value={m.id}>{m.name} (all)</option>
                  {m.children.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </optgroup>
              ))}
            </Select>
            <Select aria-label="Category" value={get("category_id")} onChange={(e) => setParams({ category_id: e.target.value })}>
              <option value="">Any category</option>
              {categories.data?.map((m) => (
                <optgroup key={m.id} label={m.name}>
                  <option value={m.id}>{m.name} (all)</option>
                  {m.children.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </optgroup>
              ))}
            </Select>
            {user.role === "customer_admin" && (
              <Select aria-label="Assignee" value={get("unassigned") ? "none" : get("assigned_to_id")}
                onChange={(e) => setParams(e.target.value === "none" ? { unassigned: "true", assigned_to_id: "" } : { assigned_to_id: e.target.value, unassigned: "" })}>
                <option value="">Any assignee</option>
                <option value="none">Unassigned</option>
                {agents.data?.map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}
              </Select>
            )}
            <Select aria-label="SLA" value={get("sla_state")} onChange={(e) => setParams({ sla_state: e.target.value })}>
              <option value="">Any SLA state</option>
              {(Object.keys(SLA_LABEL) as SlaState[]).map((s) => <option key={s} value={s}>{SLA_LABEL[s]}</option>)}
            </Select>
            {support && (
              <Select aria-label="Escalation" value={get("escalated")} onChange={(e) => setParams({ escalated: e.target.value })}>
                <option value="">Escalated or not</option>
                <option value="true">Has been escalated</option>
                <option value="false">Never escalated</option>
              </Select>
            )}
            <Select aria-label="Open or closed" value={get("active_only")} onChange={(e) => setParams({ active_only: e.target.value })}>
              <option value="">Open and closed</option>
              <option value="true">Open only (not resolved/closed)</option>
            </Select>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
            <label className="flex items-center gap-1">Created from
              <Input type="date" className="w-40" value={get("created_from")} onChange={(e) => setParams({ created_from: e.target.value })} />
            </label>
            <label className="flex items-center gap-1">to
              <Input type="date" className="w-40" value={get("created_to")} onChange={(e) => setParams({ created_to: e.target.value })} />
            </label>
            <label className="ml-auto flex items-center gap-1">Sort
              <Select className="w-40" value={get("sort") || "created_at"} onChange={(e) => setParams({ sort: e.target.value })}>
                <option value="created_at">Created</option>
                <option value="updated_at">Last updated</option>
                <option value="priority">Priority</option>
                <option value="sla">SLA urgency</option>
                <option value="status">Status</option>
                <option value="code">Ticket ID</option>
              </Select>
              <Select className="w-32" value={get("order") || "desc"} onChange={(e) => setParams({ order: e.target.value })} aria-label="Order">
                <option value="desc">Descending</option>
                <option value="asc">Ascending</option>
              </Select>
            </label>
          </div>
        </div>
        {error && <div className="p-3"><Alert>{error}</Alert></div>}
        {loading && !data ? <Spinner /> : data && data.items.length === 0 ? (
          <EmptyState title="No tickets found">
            {hasFilters ? "Try changing the filters." : user.role !== "support_agent" ? "Raise a new ticket to get help." : "Nothing in your queue."}
          </EmptyState>
        ) : data && (
          <>
            <Table>
              <thead className="bg-slate-50">
                <tr>
                  <Th>Ticket</Th><Th>Status</Th><Th>Priority</Th><Th>SLA</Th><Th>Module / Category</Th>
                  {support && <Th>Requester</Th>}<Th>Assignee</Th><Th>Updated</Th>
                </tr>
              </thead>
              <tbody className={`divide-y divide-slate-100 ${loading ? "opacity-60" : ""}`}>
                {data.items.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50">
                    <Td className="max-w-xs">
                      <Link href={`/tickets/${t.id}`} className="block">
                        <span className="font-mono text-xs text-slate-500">{t.code}</span>
                        <span className="block truncate font-medium text-brand-700 hover:underline">{t.subject}</span>
                      </Link>
                    </Td>
                    <Td><StatusBadge status={t.status} /></Td>
                    <Td><PriorityBadge priority={t.priority} /></Td>
                    <Td>{t.status === "closed" ? <span className="text-xs text-slate-400">—</span> : <SlaCell sla={t.sla} />}</Td>
                    <Td className="text-xs"><div>{t.module.name}</div><div className="text-slate-500">{t.category.name}</div></Td>
                    {support && <Td className="text-xs">{t.created_by.name}</Td>}
                    <Td className="text-xs">
                      {t.assigned_to?.name ?? <span className="text-slate-400">Unassigned</span>}
                      {t.support_level && <div className="text-slate-500">{t.support_level.name}</div>}
                    </Td>
                    <Td className="text-xs whitespace-nowrap">{fmtDateTime(t.updated_at)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={page} pageSize={20} total={data.total} onPage={(p) => setParams({ page: String(p) }, false)} />
          </>
        )}
      </Card>
    </>
  );
}
