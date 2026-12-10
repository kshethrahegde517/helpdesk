"use client";

import { Pencil, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";

import { RequireRole } from "@/components/AppShell";
import {
  Alert, Badge, Button, Card, Checkbox, EmptyState, Field, Input, Modal, PageHeader, Spinner, Table, Td, Th, useToast,
} from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import type { SupportLevel } from "@/lib/types";
import { useApi } from "@/lib/useApi";

export default function SupportLevelsPage() {
  return (
    <RequireRole roles={["customer_admin"]}>
      <SupportLevels />
    </RequireRole>
  );
}

function SupportLevels() {
  const { data, error, loading, reload } = useApi<SupportLevel[]>("/support-levels");
  const [editing, setEditing] = useState<SupportLevel | "new" | null>(null);

  return (
    <>
      <PageHeader
        title="Support levels"
        description="Tiers used for escalation. Tickets can only be escalated to a level with a higher rank. Assign agents to levels on the Users page."
        actions={<Button icon={<Plus className="size-4" />} onClick={() => setEditing("new")}>New level</Button>}
      />
      <Card bodyClassName="p-0">
        {error && <div className="p-3"><Alert>{error}</Alert></div>}
        {loading && !data ? <Spinner /> : data && data.length === 0 ? (
          <EmptyState title="No support levels yet">Create levels such as L1, L2 and L3 to enable tiered escalation.</EmptyState>
        ) : data && (
          <Table>
            <thead className="bg-slate-50">
              <tr><Th>Rank</Th><Th>Name</Th><Th>Description</Th><Th className="text-right">Active agents</Th><Th>Status</Th><Th /></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.map((l) => (
                <tr key={l.id}>
                  <Td className="tabular">{l.rank}</Td>
                  <Td className="font-medium text-slate-900">{l.name}</Td>
                  <Td>{l.description ?? "—"}</Td>
                  <Td className="tabular text-right">{l.agent_count}</Td>
                  <Td>{l.is_active ? <Badge className="bg-green-50 text-green-800 ring-green-200">Active</Badge> : <Badge>Inactive</Badge>}</Td>
                  <Td className="text-right">
                    <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => setEditing(l)}>Edit</Button>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      {editing && (
        <LevelModal level={editing === "new" ? null : editing} nextRank={(data?.reduce((m, l) => Math.max(m, l.rank), 0) ?? 0) + 1}
          onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void reload(); }} />
      )}
    </>
  );
}

function LevelModal({ level, nextRank, onClose, onSaved }: {
  level: SupportLevel | null; nextRank: number; onClose: () => void; onSaved: () => void;
}) {
  const toast = useToast();
  const [name, setName] = useState(level?.name ?? "");
  const [rank, setRank] = useState(String(level?.rank ?? nextRank));
  const [description, setDescription] = useState(level?.description ?? "");
  const [active, setActive] = useState(level?.is_active ?? true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const body = { name, rank: Number(rank), description: description || null, is_active: active };
    try {
      if (level) await api(`/support-levels/${level.id}`, { method: "PUT", body });
      else await api("/support-levels", { method: "POST", body });
      toast("success", level ? "Support level updated" : "Support level created");
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={level ? "Edit support level" : "New support level"}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="level" loading={saving}>Save</Button></>}>
      <form id="level" onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label="Name" required>{(id) => <Input id={id} required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <Field label="Rank" required hint="Higher rank = more senior. Must be unique.">
          {(id) => <Input id={id} type="number" min={1} max={100} required value={rank} onChange={(e) => setRank(e.target.value)} />}
        </Field>
        <Field label="Description">{(id) => <Input id={id} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />}</Field>
        <Checkbox label="Active" checked={active} onChange={setActive} />
      </form>
    </Modal>
  );
}
