"use client";

import { Plus, Search } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";

import { RequireRole } from "@/components/AppShell";
import { passwordProblem } from "@/components/ChangePasswordForm";
import {
  Alert, Badge, Button, Card, EmptyState, Field, Input, Modal, PageHeader, Pagination, Select, Spinner, Table, Td, Th,
  useToast,
} from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import type { Page, Tenant } from "@/lib/types";
import { useApi } from "@/lib/useApi";

export default function CompaniesPage() {
  return (
    <RequireRole roles={["super_admin"]}>
      <Companies />
    </RequireRole>
  );
}

function Companies() {
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [active, setActive] = useState("");
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const { data, error, loading, reload } = useApi<Page<Tenant>>("/tenants", {
    q: search, is_active: active === "" ? undefined : active, page, page_size: 20,
  });

  return (
    <>
      <PageHeader
        title="Customer companies"
        description="Each company is an isolated workspace with its own users, tickets and settings."
        actions={<Button icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New company</Button>}
      />
      <Card bodyClassName="p-0">
        <form
          className="flex flex-wrap gap-2 border-b border-slate-100 p-3"
          onSubmit={(e) => { e.preventDefault(); setPage(1); setSearch(q); }}
        >
          <Input placeholder="Search name or code" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
          <Select value={active} onChange={(e) => { setActive(e.target.value); setPage(1); }} className="w-40" aria-label="Status filter">
            <option value="">All statuses</option>
            <option value="true">Active</option>
            <option value="false">Inactive</option>
          </Select>
          <Button type="submit" variant="secondary" icon={<Search className="size-4" />}>Search</Button>
        </form>
        {error && <div className="p-3"><Alert>{error}</Alert></div>}
        {loading && !data ? <Spinner /> : data && data.items.length === 0 ? (
          <EmptyState title="No companies found">Create the first customer company to get started.</EmptyState>
        ) : data && (
          <>
            <Table>
              <thead className="bg-slate-50">
                <tr><Th>Company</Th><Th>Code</Th><Th>Status</Th><Th className="text-right">Users</Th>
                  <Th className="text-right">Open tickets</Th><Th className="text-right">Total tickets</Th><Th>Created</Th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50">
                    <Td><Link href={`/companies/${t.id}`} className="font-medium text-brand-700 hover:underline">{t.name}</Link></Td>
                    <Td className="font-mono text-xs">{t.code}</Td>
                    <Td>{t.is_active ? <Badge className="bg-green-50 text-green-800 ring-green-200">Active</Badge>
                      : <Badge>Inactive</Badge>}</Td>
                    <Td className="tabular text-right">{t.user_count}</Td>
                    <Td className="tabular text-right">{t.open_ticket_count}</Td>
                    <Td className="tabular text-right">{t.ticket_count}</Td>
                    <Td>{fmtDate(t.created_at)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={page} pageSize={20} total={data.total} onPage={setPage} />
          </>
        )}
      </Card>
      <CreateCompanyModal open={creating} onClose={() => setCreating(false)} onCreated={() => { setCreating(false); void reload(); }} />
    </>
  );
}

function CreateCompanyModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: "", code: "", admin_name: "", admin_email: "", admin_password: "" });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const codeError = form.code && !/^[A-Za-z][A-Za-z0-9]{1,9}$/.test(form.code)
    ? "2–10 letters/digits, starting with a letter" : null;
  const pwError = form.admin_password ? passwordProblem(form.admin_password) : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (codeError || pwError) return;
    setSaving(true);
    setError(null);
    try {
      await api("/tenants", {
        method: "POST",
        body: {
          name: form.name, code: form.code,
          admin: { full_name: form.admin_name, email: form.admin_email, password: form.admin_password },
        },
      });
      toast("success", `Company ${form.name} created`);
      setForm({ name: "", code: "", admin_name: "", admin_email: "", admin_password: "" });
      onCreated();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="New customer company"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" form="create-company" loading={saving}>Create company</Button></>}>
      <form id="create-company" onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label="Company name" required>{(id) => <Input id={id} required value={form.name} onChange={set("name")} />}</Field>
        <Field label="Company code" required error={codeError}
          hint="Short unique code used as the ticket ID prefix (e.g. ACME → ACME-000001). Cannot be changed later.">
          {(id) => <Input id={id} required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} maxLength={10} />}
        </Field>
        <fieldset className="space-y-4 rounded-md p-3 ring-1 ring-slate-200">
          <legend className="px-1 text-sm font-medium text-slate-700">First Customer Admin</legend>
          <Field label="Full name" required>{(id) => <Input id={id} required value={form.admin_name} onChange={set("admin_name")} />}</Field>
          <Field label="Email" required>{(id) => <Input id={id} type="email" required value={form.admin_email} onChange={set("admin_email")} />}</Field>
          <Field label="Temporary password" required error={pwError}
            hint="The admin must change it at first sign-in. Share it with them securely.">
            {(id) => <Input id={id} type="text" autoComplete="off" required value={form.admin_password} onChange={set("admin_password")} />}
          </Field>
        </fieldset>
      </form>
    </Modal>
  );
}
