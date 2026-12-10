"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState, type FormEvent } from "react";

import { RequireRole } from "@/components/AppShell";
import { Alert, Badge, Button, Field, Input, Modal, PageHeader, Spinner, useToast } from "@/components/ui";
import { UsersPanel } from "@/components/UsersPanel";
import { api, errorMessage } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import type { Tenant } from "@/lib/types";
import { useApi } from "@/lib/useApi";

export default function CompanyDetailPage() {
  return (
    <RequireRole roles={["super_admin"]}>
      <CompanyDetail />
    </RequireRole>
  );
}

function CompanyDetail() {
  const { id } = useParams<{ id: string }>();
  const toast = useToast();
  const { data: tenant, error, setData } = useApi<Tenant>(`/tenants/${id}`);
  const [editing, setEditing] = useState(false);
  const [confirmToggle, setConfirmToggle] = useState(false);
  const [busy, setBusy] = useState(false);

  async function toggleActive() {
    if (!tenant) return;
    setBusy(true);
    try {
      const t = await api<Tenant>(`/tenants/${tenant.id}`, { method: "PATCH", body: { is_active: !tenant.is_active } });
      setData(t);
      toast("success", t.is_active ? "Company activated" : "Company deactivated");
      setConfirmToggle(false);
    } catch (err) {
      toast("error", errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (error) return <Alert>{error}</Alert>;
  if (!tenant) return <Spinner />;

  return (
    <>
      <Link href="/companies" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft className="size-4" /> Companies
      </Link>
      <PageHeader
        title={tenant.name}
        description={<>Code <span className="font-mono">{tenant.code}</span> · created {fmtDate(tenant.created_at)}</>}
        actions={
          <>
            <Button variant="secondary" onClick={() => setEditing(true)}>Rename</Button>
            <Button variant={tenant.is_active ? "danger" : "primary"} onClick={() => setConfirmToggle(true)}>
              {tenant.is_active ? "Deactivate" : "Activate"}
            </Button>
          </>
        }
      />
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Status", tenant.is_active ? <Badge key="s" className="bg-green-50 text-green-800 ring-green-200">Active</Badge> : <Badge key="s">Inactive</Badge>],
          ["Users", tenant.user_count],
          ["Open tickets", tenant.open_ticket_count],
          ["Total tickets", tenant.ticket_count],
        ].map(([label, value]) => (
          <div key={label as string} className="rounded-lg bg-white p-4 ring-1 ring-slate-200">
            <div className="text-sm text-slate-500">{label}</div>
            <div className="tabular mt-1 text-xl font-semibold text-slate-900">{value}</div>
          </div>
        ))}
      </div>
      <UsersPanel scope={{ kind: "company", tenantId: tenant.id }} />

      {editing && (
        <RenameModal tenant={tenant} onClose={() => setEditing(false)} onSaved={(t) => { setData(t); setEditing(false); }} />
      )}
      <Modal open={confirmToggle} onClose={() => setConfirmToggle(false)}
        title={tenant.is_active ? "Deactivate company?" : "Activate company?"}
        footer={<><Button variant="secondary" onClick={() => setConfirmToggle(false)}>Cancel</Button>
          <Button variant={tenant.is_active ? "danger" : "primary"} loading={busy} onClick={() => void toggleActive()}>
            {tenant.is_active ? "Deactivate" : "Activate"}</Button></>}>
        <p className="text-sm text-slate-700">
          {tenant.is_active
            ? "All users of this company will be signed out and unable to sign in. Their data is kept and becomes available again when the company is reactivated."
            : "Users of this company will be able to sign in again."}
        </p>
      </Modal>
    </>
  );
}

function RenameModal({ tenant, onClose, onSaved }: { tenant: Tenant; onClose: () => void; onSaved: (t: Tenant) => void }) {
  const [name, setName] = useState(tenant.name);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      onSaved(await api<Tenant>(`/tenants/${tenant.id}`, { method: "PATCH", body: { name } }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }
  return (
    <Modal open onClose={onClose} title="Rename company"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="rename" loading={saving}>Save</Button></>}>
      <form id="rename" onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label="Company name" required>{(id) => <Input id={id} required value={name} onChange={(e) => setName(e.target.value)} />}</Field>
      </form>
    </Modal>
  );
}
