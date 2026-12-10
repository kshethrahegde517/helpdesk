"use client";

import Link from "next/link";
import { useState } from "react";

import { StatusBadge } from "@/components/badges";
import { RequireRole } from "@/components/AppShell";
import { Alert, Button, Card, EmptyState, Input, PageHeader, Pagination, Select, Spinner, Table, Td, Th } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import type { Escalation, Page, SupportLevel } from "@/lib/types";
import { useApi } from "@/lib/useApi";

export default function EscalationsPage() {
  return (
    <RequireRole roles={["customer_admin"]}>
      <Escalations />
    </RequireRole>
  );
}

function Escalations() {
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [level, setLevel] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const levels = useApi<SupportLevel[]>("/support-levels");
  const { data, error, loading } = useApi<Page<Escalation>>("/escalations", {
    q: search, to_level_id: level, date_from: from, date_to: to, page, page_size: 20,
  });

  return (
    <>
      <PageHeader
        title="Escalations"
        description="History of every escalation in your company: reason, date, previous and new assignee."
        actions={<Link href="/tickets?status=escalated"><Button variant="secondary">View tickets currently escalated</Button></Link>}
      />
      <Card bodyClassName="p-0">
        <form className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3" onSubmit={(e) => { e.preventDefault(); setPage(1); setSearch(q); }}>
          <Input placeholder="Ticket ID, subject or reason" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
          <Select value={level} onChange={(e) => { setLevel(e.target.value); setPage(1); }} className="w-44" aria-label="Target level">
            <option value="">Any target level</option>
            {levels.data?.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </Select>
          <label className="flex items-center gap-1 text-sm text-slate-600">From
            <Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} className="w-40" /></label>
          <label className="flex items-center gap-1 text-sm text-slate-600">to
            <Input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} className="w-40" /></label>
          <Button type="submit" variant="secondary">Search</Button>
        </form>
        {error && <div className="p-3"><Alert>{error}</Alert></div>}
        {loading && !data ? <Spinner /> : data && data.items.length === 0 ? <EmptyState title="No escalations found" /> : data && (
          <>
            <Table>
              <thead className="bg-slate-50">
                <tr><Th>Date</Th><Th>Ticket</Th><Th>Current status</Th><Th>From</Th><Th>To</Th><Th>Escalated by</Th><Th>Reason</Th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((e) => (
                  <tr key={e.id} className="hover:bg-slate-50">
                    <Td className="text-xs whitespace-nowrap">{fmtDateTime(e.created_at)}</Td>
                    <Td className="max-w-56">
                      <Link href={`/tickets/${e.ticket_id}`}>
                        <span className="font-mono text-xs text-slate-500">{e.ticket_code}</span>
                        <span className="block truncate text-brand-700 hover:underline">{e.ticket_subject}</span>
                      </Link>
                    </Td>
                    <Td><StatusBadge status={e.ticket_status} /></Td>
                    <Td className="text-xs">{e.from_assignee?.name ?? "Unassigned"}{e.from_level && <div className="text-slate-500">{e.from_level.name}</div>}</Td>
                    <Td className="text-xs">{e.to_assignee?.name ?? "Level queue"}{e.to_level && <div className="text-slate-500">{e.to_level.name}</div>}</Td>
                    <Td className="text-xs">{e.escalated_by.name}</Td>
                    <Td className="max-w-xs text-xs">{e.reason}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={page} pageSize={20} total={data.total} onPage={setPage} />
          </>
        )}
      </Card>
    </>
  );
}
