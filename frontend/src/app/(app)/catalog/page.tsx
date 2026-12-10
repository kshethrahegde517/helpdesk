"use client";

import { Pencil, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";

import { RequireRole } from "@/components/AppShell";
import {
  Alert, Badge, Button, Card, Checkbox, EmptyState, Field, Input, Modal, PageHeader, Spinner, Tabs, useToast,
} from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { useUser } from "@/lib/auth";
import type { CatalogNode } from "@/lib/types";
import { useApi } from "@/lib/useApi";

type Kind = "modules" | "categories";
const LABELS: Record<Kind, { one: string; child: string }> = {
  modules: { one: "module", child: "submodule" },
  categories: { one: "category", child: "subcategory" },
};

export default function CatalogPage() {
  const user = useUser();
  const [kind, setKind] = useState<Kind>("modules");
  return (
    <RequireRole roles={["super_admin", "customer_admin"]}>
      <PageHeader
        title={user.role === "super_admin" ? "Shared modules & categories" : "Modules & categories"}
        description={
          user.role === "super_admin"
            ? "Shared items are available to every company when raising tickets."
            : "Shared items come from the platform and are read-only. Add your own company-specific items here."
        }
      />
      <Tabs
        tabs={[{ value: "modules", label: "Modules & submodules" }, { value: "categories", label: "Categories & subcategories" }]}
        value={kind}
        onChange={setKind}
      />
      <CatalogTree key={kind} kind={kind} />
    </RequireRole>
  );
}

type Editing = { mode: "create"; parent: CatalogNode | null } | { mode: "edit"; node: CatalogNode };

function CatalogTree({ kind }: { kind: Kind }) {
  const user = useUser();
  const { data, error, loading, reload } = useApi<CatalogNode[]>(`/catalog/${kind}`, { include_inactive: true });
  const [editing, setEditing] = useState<Editing | null>(null);
  const label = LABELS[kind];
  // An item is editable when it belongs to the caller's scope (shared for Super Admin, own company otherwise).
  const editable = (n: CatalogNode) => (user.role === "super_admin" ? n.tenant_id === null : n.tenant_id === user.tenant_id);

  return (
    <Card
      bodyClassName="p-0"
      actions={<Button icon={<Plus className="size-4" />} onClick={() => setEditing({ mode: "create", parent: null })}>New {label.one}</Button>}
      title={`${data?.length ?? 0} ${kind}`}
    >
      {error && <div className="p-3"><Alert>{error}</Alert></div>}
      {loading && !data ? <Spinner /> : data && data.length === 0 ? (
        <EmptyState title={`No ${kind} yet`} />
      ) : data && (
        <ul className="divide-y divide-slate-100">
          {data.map((node) => (
            <li key={node.id} className="px-4 py-3">
              <NodeRow node={node} editable={editable(node)} onEdit={() => setEditing({ mode: "edit", node })}
                onAddChild={editable(node) ? () => setEditing({ mode: "create", parent: node }) : undefined} childLabel={label.child} />
              {node.children.length > 0 && (
                <ul className="mt-2 ml-6 space-y-2 border-l border-slate-200 pl-4">
                  {node.children.map((c) => (
                    <li key={c.id}>
                      <NodeRow node={c} editable={editable(c)} onEdit={() => setEditing({ mode: "edit", node: c })} childLabel={label.child} />
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <NodeModal kind={kind} editing={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void reload(); }} />
      )}
    </Card>
  );
}

function NodeRow({ node, editable, onEdit, onAddChild, childLabel }: {
  node: CatalogNode; editable: boolean; onEdit: () => void; onAddChild?: () => void; childLabel: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className={node.is_active ? "font-medium text-slate-900" : "font-medium text-slate-400 line-through"}>{node.name}</span>
      {node.is_shared && <Badge className="bg-brand-50 text-brand-800 ring-brand-100">Shared</Badge>}
      {!node.is_active && <Badge>Inactive</Badge>}
      {node.description && <span className="text-sm text-slate-500">— {node.description}</span>}
      <span className="ml-auto flex gap-1">
        {onAddChild && node.is_active && (
          <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={onAddChild}>Add {childLabel}</Button>
        )}
        {editable && <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={onEdit}>Edit</Button>}
      </span>
    </div>
  );
}

function NodeModal({ kind, editing, onClose, onSaved }: {
  kind: Kind; editing: Editing; onClose: () => void; onSaved: () => void;
}) {
  const toast = useToast();
  const node = editing.mode === "edit" ? editing.node : null;
  const parent = editing.mode === "create" ? editing.parent : null;
  const [name, setName] = useState(node?.name ?? "");
  const [description, setDescription] = useState(node?.description ?? "");
  const [active, setActive] = useState(node?.is_active ?? true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const what = parent || node?.parent_id ? LABELS[kind].child : LABELS[kind].one;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (node) {
        await api(`/catalog/${kind}/${node.id}`, { method: "PATCH", body: { name, description, is_active: active } });
      } else {
        await api(`/catalog/${kind}`, { method: "POST", body: { name, description: description || null, parent_id: parent?.id ?? null } });
      }
      toast("success", `${what[0].toUpperCase()}${what.slice(1)} saved`);
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={node ? `Edit ${what}` : parent ? `New ${what} in ${parent.name}` : `New ${what}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="node" loading={saving}>Save</Button></>}>
      <form id="node" onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label="Name" required>{(id) => <Input id={id} required maxLength={150} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <Field label="Description">{(id) => <Input id={id} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />}</Field>
        {node && (
          <>
            <Checkbox label="Active (available for new tickets)" checked={active} onChange={setActive} />
            {!active && node.children.length > 0 && (
              <Alert kind="info">Its {LABELS[kind].child}s will also become unavailable for new tickets.</Alert>
            )}
          </>
        )}
      </form>
    </Modal>
  );
}
