"use client";

import Link from "next/link";

import { PriorityBadge, SlaCell, StatusBadge } from "@/components/badges";
import { BarList, SlaSummary, StatTile, VolumeChart } from "@/components/charts";
import { Alert, Badge, Button, Card, EmptyState, PageHeader, Spinner, Table, Td, Th } from "@/components/ui";
import { useUser } from "@/lib/auth";
import { fmtDateTime, PRIORITIES, PRIORITY_LABEL, ROLE_LABEL, STATUS_LABEL, STATUSES } from "@/lib/format";
import type {
  AgentDashboard, CompanyDashboard, CountMap, CustomerDashboard, Dashboard, PlatformDashboard, Role, TicketListItem,
} from "@/lib/types";
import { useApi } from "@/lib/useApi";

export default function DashboardPage() {
  const user = useUser();
  const { data, error } = useApi<Dashboard>("/dashboard");
  return (
    <>
      <PageHeader title={`Welcome, ${user.full_name.split(" ")[0]}`} description={user.tenant_name ?? "Platform overview"} />
      {error && <Alert>{error}</Alert>}
      {!data ? !error && <Spinner /> : data.role === "super_admin" ? <PlatformView d={data} />
        : data.role === "customer_admin" ? <CompanyView d={data} />
        : data.role === "support_agent" ? <AgentView d={data} /> : <CustomerView d={data} />}
    </>
  );
}

function statusRows(m: CountMap, link?: (s: string) => string) {
  return STATUSES.map((s) => ({ key: s, label: link ? <Link href={link(s)} className="hover:underline">{STATUS_LABEL[s]}</Link> : STATUS_LABEL[s], value: m[s] ?? 0 }));
}
function priorityRows(m: CountMap) {
  return PRIORITIES.map((p) => ({ key: p, label: PRIORITY_LABEL[p], value: m[p] ?? 0 }));
}

function TicketTable({ items, showRequester }: { items: TicketListItem[]; showRequester?: boolean }) {
  if (items.length === 0) return <EmptyState title="No tickets" />;
  return (
    <Table>
      <thead className="bg-slate-50">
        <tr><Th>Ticket</Th><Th>Status</Th><Th>Priority</Th><Th>SLA</Th>{showRequester && <Th>Requester</Th>}<Th>Updated</Th></tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {items.map((t) => (
          <tr key={t.id} className="hover:bg-slate-50">
            <Td className="max-w-xs">
              <Link href={`/tickets/${t.id}`}>
                <span className="font-mono text-xs text-slate-500">{t.code}</span>
                <span className="block truncate font-medium text-brand-700 hover:underline">{t.subject}</span>
              </Link>
            </Td>
            <Td><StatusBadge status={t.status} /></Td>
            <Td><PriorityBadge priority={t.priority} /></Td>
            <Td>{t.status === "closed" ? "—" : <SlaCell sla={t.sla} />}</Td>
            {showRequester && <Td className="text-xs">{t.created_by.name}</Td>}
            <Td className="text-xs whitespace-nowrap">{fmtDateTime(t.updated_at)}</Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

function PlatformView({ d }: { d: PlatformDashboard }) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Companies" value={d.companies.total} sub={`${d.companies.active} active · ${d.companies.inactive} inactive`} />
        <StatTile label="Company users" value={d.users.total}
          sub={(["customer_admin", "support_agent", "customer_user"] as Role[]).map((r) => `${d.users.by_role[r] ?? 0} ${ROLE_LABEL[r].split(" ")[1].toLowerCase()}s`).join(" · ")} />
        <StatTile label="Open tickets" value={d.tickets.active} sub={`${d.tickets.total} total`} />
        <StatTile label="Created in last 30 days" value={d.tickets.created_last_30_days} />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Ticket volume (all companies)"><VolumeChart data={d.volume_30_days} /></Card>
        <Card title="SLA state of open tickets"><SlaSummary counts={d.tickets.sla_active} /></Card>
        <Card title="Tickets by status"><BarList rows={statusRows(d.tickets.by_status)} /></Card>
        <Card title="Tickets by priority"><BarList rows={priorityRows(d.tickets.by_priority)} /></Card>
      </div>
      <Card title="Companies" bodyClassName="p-0" actions={<Link href="/companies"><Button size="sm" variant="secondary">Manage companies</Button></Link>}>
        {d.company_stats.length === 0 ? <EmptyState title="No companies yet" /> : (
          <Table>
            <thead className="bg-slate-50">
              <tr><Th>Company</Th><Th>Status</Th><Th className="text-right">Users</Th><Th className="text-right">Open tickets</Th>
                <Th className="text-right">Open & breached</Th><Th className="text-right">Total tickets</Th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {d.company_stats.map((c) => (
                <tr key={c.id}>
                  <Td><Link href={`/companies/${c.id}`} className="font-medium text-brand-700 hover:underline">{c.name}</Link> <span className="font-mono text-xs text-slate-500">{c.code}</span></Td>
                  <Td>{c.is_active ? <Badge className="bg-green-50 text-green-800 ring-green-200">Active</Badge> : <Badge>Inactive</Badge>}</Td>
                  <Td className="tabular text-right">{c.users}</Td>
                  <Td className="tabular text-right">{c.active_tickets}</Td>
                  <Td className="tabular text-right">{c.breached_active}</Td>
                  <Td className="tabular text-right">{c.tickets}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}

function CompanyView({ d }: { d: CompanyDashboard }) {
  const t = d.tickets;
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Link href="/tickets?active_only=true"><StatTile label="Open tickets" value={t.active} sub={`${t.total} total`} /></Link>
        <Link href="/tickets?unassigned=true&active_only=true"><StatTile label="Unassigned" value={t.unassigned} sub="open, waiting for an agent" /></Link>
        <Link href="/tickets?status=escalated"><StatTile label="Escalated" value={t.escalated} sub="currently in Escalated status" /></Link>
        <StatTile label="New tickets" value={t.created_last_7_days} sub={`last 7 days · ${t.created_last_30_days} in 30 days`} />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Ticket volume"><VolumeChart data={d.volume_30_days} /></Card>
        <Card title="SLA state of open tickets">
          <SlaSummary counts={t.sla_active} hrefFor={(s) => `/tickets?sla_state=${s}&active_only=true`} />
        </Card>
        <Card title="Ticket status summary"><BarList rows={statusRows(t.by_status, (s) => `/tickets?status=${s}`)} /></Card>
        <Card title="Open tickets by priority"><BarList rows={priorityRows(t.by_priority)} /></Card>
      </div>
      <Card title="Company users" actions={<Link href="/users"><Button size="sm" variant="secondary">Manage users</Button></Link>}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(["customer_admin", "support_agent", "customer_user"] as Role[]).map((r) => (
            <div key={r}><div className="text-sm text-slate-500">{ROLE_LABEL[r]}s</div><div className="tabular text-xl font-semibold">{d.users.by_role[r] ?? 0}</div></div>
          ))}
          <div><div className="text-sm text-slate-500">Inactive users</div><div className="tabular text-xl font-semibold">{d.users.inactive}</div></div>
        </div>
      </Card>
    </div>
  );
}

function AgentView({ d }: { d: AgentDashboard }) {
  const user = useUser();
  const mine = `/tickets?assigned_to_id=${user.id}`;
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Link href={`${mine}&active_only=true`}><StatTile label="My open tickets" value={d.assigned_active} /></Link>
        <Link href={`${mine}&status=pending_customer`}><StatTile label="Pending customer" value={d.pending_customer} sub="waiting on the requester" /></Link>
        <Link href="/tickets?unassigned=true&active_only=true"><StatTile label="Unassigned queue" value={d.queue_unassigned} sub="available to pick up" /></Link>
        <StatTile label="Resolved" value={d.resolved_last_30_days} sub="by me, last 30 days" />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="SLA state of my open tickets">
          <SlaSummary counts={d.sla_active} hrefFor={(s) => `${mine}&sla_state=${s}&active_only=true`} />
        </Card>
        <Card title="My tickets by status"><BarList rows={statusRows(d.by_status, (s) => `${mine}&status=${s}`)} /></Card>
      </div>
      <Card title="Most urgent of my tickets" bodyClassName="p-0"><TicketTable items={d.urgent} showRequester /></Card>
    </div>
  );
}

function CustomerView({ d }: { d: CustomerDashboard }) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Link href="/tickets"><StatTile label="My tickets" value={d.total} /></Link>
        <Link href="/tickets?active_only=true"><StatTile label="Open" value={d.active} /></Link>
        <Link href="/tickets?status=pending_customer"><StatTile label="Awaiting my reply" value={d.awaiting_my_reply} /></Link>
        <Link href="/tickets?status=resolved"><StatTile label="Resolved — please confirm" value={d.by_status.resolved ?? 0} /></Link>
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Recently updated" bodyClassName="p-0" className="lg:col-span-2"
          actions={<Link href="/tickets/new"><Button size="sm">New ticket</Button></Link>}>
          <TicketTable items={d.recent} />
        </Card>
        <Card title="My tickets by status"><BarList rows={statusRows(d.by_status, (s) => `/tickets?status=${s}`)} emptyText="You haven't raised any tickets yet" /></Card>
      </div>
    </div>
  );
}
