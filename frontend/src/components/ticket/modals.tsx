"use client";

import { useState, type FormEvent } from "react";

import { Alert, Button, Field, Input, Modal, Select, Textarea } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { PRIORITIES, PRIORITY_LABEL } from "@/lib/format";
import type { CatalogNode, Priority, SupportLevel, TicketDetail, User } from "@/lib/types";
import { useApi } from "@/lib/useApi";

export function EditTicketModal({ ticket, onClose, onSaved }: {
  ticket: TicketDetail; onClose: () => void; onSaved: (t: TicketDetail) => void;
}) {
  const modules = useApi<CatalogNode[]>("/catalog/modules");
  const categories = useApi<CatalogNode[]>("/catalog/categories");
  const [subject, setSubject] = useState(ticket.subject);
  const [description, setDescription] = useState(ticket.description);
  const [moduleId, setModuleId] = useState(String(ticket.module.id));
  const [submoduleId, setSubmoduleId] = useState(ticket.submodule ? String(ticket.submodule.id) : "");
  const [categoryId, setCategoryId] = useState(String(ticket.category.id));
  const [subcategoryId, setSubcategoryId] = useState(ticket.subcategory ? String(ticket.subcategory.id) : "");
  const [priority, setPriority] = useState<Priority>(ticket.priority);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // The ticket's current items may have been deactivated; keep them selectable.
  const withCurrent = (list: CatalogNode[] | null, current: { id: number; name: string }) =>
    list && !list.some((n) => n.id === current.id)
      ? [...list, { id: current.id, name: `${current.name} (inactive)`, children: [] } as unknown as CatalogNode]
      : list ?? [];
  const moduleList = withCurrent(modules.data, ticket.module);
  const categoryList = withCurrent(categories.data, ticket.category);
  const selModule = moduleList.find((m) => String(m.id) === moduleId);
  const category = categoryList.find((c) => String(c.id) === categoryId);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const body: Record<string, unknown> = {};
    if (subject !== ticket.subject) body.subject = subject;
    if (description !== ticket.description) body.description = description;
    if (priority !== ticket.priority) body.priority = priority;
    if (moduleId !== String(ticket.module.id)) body.module_id = Number(moduleId);
    if (submoduleId) body.submodule_id = Number(submoduleId);
    else if (ticket.submodule) body.clear_submodule = true;
    if (categoryId !== String(ticket.category.id)) body.category_id = Number(categoryId);
    if (subcategoryId) body.subcategory_id = Number(subcategoryId);
    else if (ticket.subcategory) body.clear_subcategory = true;
    try {
      onSaved(await api<TicketDetail>(`/tickets/${ticket.id}`, { method: "PATCH", body }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open wide onClose={onClose} title={`Edit ${ticket.code}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="edit-ticket" loading={saving}>Save changes</Button></>}>
      <form id="edit-ticket" onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label="Subject" required>{(id) => <Input id={id} required minLength={3} maxLength={255} value={subject} onChange={(e) => setSubject(e.target.value)} />}</Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Module" required>
            {(id) => (
              <Select id={id} value={moduleId} onChange={(e) => { setModuleId(e.target.value); setSubmoduleId(""); }}>
                {moduleList.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </Select>
            )}
          </Field>
          <Field label="Submodule">
            {(id) => (
              <Select id={id} value={submoduleId} onChange={(e) => setSubmoduleId(e.target.value)}>
                <option value="">None</option>
                {selModule?.children.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </Select>
            )}
          </Field>
          <Field label="Category" required>
            {(id) => (
              <Select id={id} value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setSubcategoryId(""); }}>
                {categoryList.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            )}
          </Field>
          <Field label="Subcategory">
            {(id) => (
              <Select id={id} value={subcategoryId} onChange={(e) => setSubcategoryId(e.target.value)}>
                <option value="">None</option>
                {category?.children.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            )}
          </Field>
          <Field label="Priority" hint="Changing priority applies that priority's SLA targets.">
            {(id) => (
              <Select id={id} value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
                {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
              </Select>
            )}
          </Field>
        </div>
        <Field label="Description" required>
          {(id) => <Textarea id={id} required rows={6} value={description} onChange={(e) => setDescription(e.target.value)} />}
        </Field>
      </form>
    </Modal>
  );
}

export function EscalateModal({ ticket, onClose, onSaved }: {
  ticket: TicketDetail; onClose: () => void; onSaved: (t: TicketDetail | null) => void;
}) {
  const levels = useApi<SupportLevel[]>("/support-levels");
  const agents = useApi<User[]>("/users/agents");
  const [reason, setReason] = useState("");
  const [levelId, setLevelId] = useState("");
  const [agentId, setAgentId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const currentRank = levels.data?.find((l) => l.id === ticket.support_level?.id)?.rank ?? null;
  const higherLevels = (levels.data ?? []).filter((l) => l.is_active && (currentRank === null || l.rank > currentRank));
  const candidateAgents = (agents.data ?? []).filter((a) => {
    if (a.id === ticket.assigned_to?.id) return false;
    if (levelId) return a.support_level_id === Number(levelId);
    if (currentRank === null) return true;
    const rank = levels.data?.find((l) => l.id === a.support_level_id)?.rank;
    return rank !== undefined && rank > currentRank;
  });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const r = await api<TicketDetail | null>(`/tickets/${ticket.id}/escalate`, {
        method: "POST",
        body: { reason, to_level_id: levelId ? Number(levelId) : null, to_assignee_id: agentId ? Number(agentId) : null },
      });
      onSaved(r);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={`Escalate ${ticket.code}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" form="escalate" variant="danger" loading={saving} disabled={reason.trim().length < 5 || (!levelId && !agentId)}>Escalate</Button></>}>
      <form id="escalate" onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <p className="text-sm text-slate-600">
          Current: {ticket.assigned_to?.name ?? "Unassigned"}
          {ticket.support_level ? ` · ${ticket.support_level.name}` : ""}. Escalation goes to a more senior level or agent and is recorded in
          the ticket&apos;s escalation history.
        </p>
        <Field label="Escalate to support level" hint={higherLevels.length === 0 ? "No higher support level is configured." : "Leave the agent empty to place it in that level's queue."}>
          {(id) => (
            <Select id={id} value={levelId} onChange={(e) => { setLevelId(e.target.value); setAgentId(""); }}>
              <option value="">{higherLevels.length ? "Select level…" : "—"}</option>
              {higherLevels.map((l) => <option key={l.id} value={l.id}>{l.name} (rank {l.rank})</option>)}
            </Select>
          )}
        </Field>
        <Field label="Senior agent (optional)">
          {(id) => (
            <Select id={id} value={agentId} onChange={(e) => setAgentId(e.target.value)}>
              <option value="">{candidateAgents.length ? "Any agent in the level" : "No eligible agents"}</option>
              {candidateAgents.map((a) => (
                <option key={a.id} value={a.id}>{a.full_name}{a.support_level_name ? ` · ${a.support_level_name}` : ""}</option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Reason" required hint="At least 5 characters.">
          {(id) => <Textarea id={id} required minLength={5} maxLength={2000} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
      </form>
    </Modal>
  );
}
