"use client";

import { KeyRound, Pencil, Plus, Search } from "lucide-react";
import { useState, type FormEvent } from "react";

import { passwordProblem } from "@/components/ChangePasswordForm";
import {
  Alert, Badge, Button, Card, Checkbox, EmptyState, Field, Input, Modal, Pagination, Select, Spinner, Table, Td, Th,
  useToast,
} from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { useUser } from "@/lib/auth";
import { fmtDateTime, ROLE_LABEL } from "@/lib/format";
import type { Page, Role, SupportLevel, User } from "@/lib/types";
import { useApi } from "@/lib/useApi";

/**
 * tenant  – Customer Admin managing their own company's users.
 * platform – Super Admin managing platform Super Admins.
 * company – Super Admin viewing one company's users; manages its Customer Admins only.
 */
export type UsersScope = { kind: "tenant" } | { kind: "platform" } | { kind: "company"; tenantId: number };

const TENANT_ROLES: Role[] = ["customer_admin", "support_agent", "customer_user"];

export function UsersPanel({ scope }: { scope: UsersScope }) {
  const me = useUser();
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");
  const [active, setActive] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<User | null>(null);
  const [resetting, setResetting] = useState<User | null>(null);
  const [creating, setCreating] = useState(false);

  const tenantId = scope.kind === "company" ? scope.tenantId : undefined;
  const { data, error, loading, reload } = useApi<Page<User>>("/users", {
    tenant_id: tenantId, q: search, role, is_active: active === "" ? undefined : active, page, page_size: 20,
  });
  const levels = useApi<SupportLevel[]>(scope.kind === "tenant" ? "/support-levels" : null);

  const canManage = (u: User) =>
    scope.kind === "tenant" || scope.kind === "platform" || u.role === "customer_admin";
  const roleOptions: Role[] =
    scope.kind === "tenant" ? TENANT_ROLES : scope.kind === "platform" ? ["super_admin"] : ["customer_admin"];

  return (
    <Card
      bodyClassName="p-0"
      title={scope.kind === "company" ? "Company users" : undefined}
      actions={
        <Button icon={<Plus className="size-4" />} onClick={() => setCreating(true)} size={scope.kind === "company" ? "sm" : "md"}>
          {scope.kind === "company" ? "Add customer admin" : scope.kind === "platform" ? "Add platform admin" : "Add user"}
        </Button>
      }
    >
      <form
        className="flex flex-wrap gap-2 border-b border-slate-100 p-3"
        onSubmit={(e) => { e.preventDefault(); setPage(1); setSearch(q); }}
      >
        <Input placeholder="Search name or email" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
        {scope.kind !== "platform" && (
          <Select value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }} className="w-44" aria-label="Role filter">
            <option value="">All roles</option>
            {TENANT_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </Select>
        )}
        <Select value={active} onChange={(e) => { setActive(e.target.value); setPage(1); }} className="w-36" aria-label="Status filter">
          <option value="">All statuses</option>
          <option value="true">Active</option>
          <option value="false">Inactive</option>
        </Select>
        <Button type="submit" variant="secondary" icon={<Search className="size-4" />}>Search</Button>
      </form>
      {error && <div className="p-3"><Alert>{error}</Alert></div>}
      {loading && !data ? <Spinner /> : data && data.items.length === 0 ? (
        <EmptyState title="No users found" />
      ) : data && (
        <>
          <Table>
            <thead className="bg-slate-50">
              <tr><Th>Name</Th><Th>Email</Th><Th>Role</Th><Th>Status</Th><Th>Last sign-in</Th><Th className="text-right">Actions</Th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.items.map((u) => (
                <tr key={u.id} className="hover:bg-slate-50">
                  <Td className="font-medium text-slate-900">
                    {u.full_name}
                    {u.id === me.id && <span className="ml-1 text-xs font-normal text-slate-500">(you)</span>}
                  </Td>
                  <Td>{u.email}</Td>
                  <Td>
                    {ROLE_LABEL[u.role]}
                    {u.support_level_name && <span className="text-slate-500"> · {u.support_level_name}</span>}
                  </Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      {u.is_active ? <Badge className="bg-green-50 text-green-800 ring-green-200">Active</Badge> : <Badge>Inactive</Badge>}
                      {u.must_change_password && <Badge className="bg-amber-50 text-amber-900 ring-amber-200">Temp password</Badge>}
                    </div>
                  </Td>
                  <Td className="whitespace-nowrap">{fmtDateTime(u.last_login_at)}</Td>
                  <Td className="text-right whitespace-nowrap">
                    {canManage(u) && (
                      <>
                        <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => setEditing(u)}>Edit</Button>
                        {u.id !== me.id && (
                          <Button size="sm" variant="ghost" icon={<KeyRound className="size-3.5" />} onClick={() => setResetting(u)}>
                            Reset password
                          </Button>
                        )}
                      </>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Pagination page={page} pageSize={20} total={data.total} onPage={setPage} />
        </>
      )}
      <CreateUserModal open={creating} onClose={() => setCreating(false)} roles={roleOptions} tenantId={tenantId}
        levels={levels.data ?? []} onSaved={() => { setCreating(false); void reload(); }} />
      {editing && (
        <EditUserModal user={editing} onClose={() => setEditing(null)} roles={scope.kind === "tenant" ? TENANT_ROLES : null}
          levels={levels.data ?? []} isSelf={editing.id === me.id} onSaved={() => { setEditing(null); void reload(); }} />
      )}
      {resetting && <ResetPasswordModal user={resetting} onClose={() => setResetting(null)} onSaved={() => { setResetting(null); void reload(); }} />}
    </Card>
  );
}

function CreateUserModal({ open, onClose, roles, tenantId, levels, onSaved }: {
  open: boolean; onClose: () => void; roles: Role[]; tenantId?: number; levels: SupportLevel[]; onSaved: () => void;
}) {
  const toast = useToast();
  const empty = { full_name: "", email: "", role: roles[0], password: "", support_level_id: "" };
  const [form, setForm] = useState(empty);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const pwError = form.password ? passwordProblem(form.password) : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (pwError) return;
    setSaving(true);
    setError(null);
    try {
      await api("/users", {
        method: "POST",
        body: {
          full_name: form.full_name, email: form.email, role: form.role, password: form.password, tenant_id: tenantId,
          support_level_id: form.role === "support_agent" && form.support_level_id ? Number(form.support_level_id) : null,
        },
      });
      toast("success", `${form.full_name} added`);
      setForm(empty);
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Add user"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="create-user" loading={saving}>Add user</Button></>}>
      <form id="create-user" onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label="Full name" required>{(id) => <Input id={id} required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />}</Field>
        <Field label="Email" required>{(id) => <Input id={id} type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />}</Field>
        {roles.length > 1 && (
          <Field label="Role" required>
            {(id) => (
              <Select id={id} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
                {roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
              </Select>
            )}
          </Field>
        )}
        {form.role === "support_agent" && (
          <Field label="Support level" hint={levels.length === 0 ? "No support levels defined yet (optional)." : undefined}>
            {(id) => (
              <Select id={id} value={form.support_level_id} onChange={(e) => setForm({ ...form, support_level_id: e.target.value })}>
                <option value="">None</option>
                {levels.filter((l) => l.is_active).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </Select>
            )}
          </Field>
        )}
        <Field label="Temporary password" required error={pwError} hint="The user must change it at first sign-in.">
          {(id) => <Input id={id} autoComplete="off" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />}
        </Field>
      </form>
    </Modal>
  );
}

function EditUserModal({ user, onClose, roles, levels, isSelf, onSaved }: {
  user: User; onClose: () => void; roles: Role[] | null; levels: SupportLevel[]; isSelf: boolean; onSaved: () => void;
}) {
  const toast = useToast();
  const [fullName, setFullName] = useState(user.full_name);
  const [role, setRole] = useState<Role>(user.role);
  const [level, setLevel] = useState(user.support_level_id ? String(user.support_level_id) : "");
  const [active, setActive] = useState(user.is_active);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const body: Record<string, unknown> = {};
    if (fullName !== user.full_name) body.full_name = fullName;
    if (roles && role !== user.role) body.role = role;
    if (active !== user.is_active) body.is_active = active;
    if (role === "support_agent" && roles) {
      if (level && Number(level) !== user.support_level_id) body.support_level_id = Number(level);
      if (!level && user.support_level_id) body.clear_support_level = true;
    }
    try {
      await api(`/users/${user.id}`, { method: "PATCH", body });
      toast("success", "User updated");
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={`Edit ${user.full_name}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="edit-user" loading={saving}>Save</Button></>}>
      <form id="edit-user" onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <p className="text-sm text-slate-600">{user.email}</p>
        <Field label="Full name" required>{(id) => <Input id={id} required value={fullName} onChange={(e) => setFullName(e.target.value)} />}</Field>
        {roles && (
          <Field label="Role" hint={isSelf ? "You cannot change your own role." : undefined}>
            {(id) => (
              <Select id={id} value={role} disabled={isSelf} onChange={(e) => setRole(e.target.value as Role)}>
                {roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
              </Select>
            )}
          </Field>
        )}
        {roles && role === "support_agent" && (
          <Field label="Support level">
            {(id) => (
              <Select id={id} value={level} onChange={(e) => setLevel(e.target.value)}>
                <option value="">None</option>
                {levels.filter((l) => l.is_active || l.id === user.support_level_id).map((l) => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
              </Select>
            )}
          </Field>
        )}
        {!isSelf && <Checkbox label="Account active" checked={active} onChange={setActive} />}
        {!active && user.is_active && (
          <Alert kind="info">Deactivating signs the user out immediately and blocks future sign-ins.</Alert>
        )}
      </form>
    </Modal>
  );
}

function ResetPasswordModal({ user, onClose, onSaved }: { user: User; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [pw, setPw] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const problem = pw ? passwordProblem(pw) : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (problem) return;
    setSaving(true);
    setError(null);
    try {
      await api(`/users/${user.id}/reset-password`, { method: "POST", body: { new_password: pw } });
      toast("success", `Temporary password set for ${user.full_name}`);
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={`Reset password for ${user.full_name}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="reset-pw" loading={saving}>Set temporary password</Button></>}>
      <form id="reset-pw" onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <p className="text-sm text-slate-600">
          The user will be signed out and must choose a new password at their next sign-in. Share the temporary password
          with them securely.
        </p>
        <Field label="Temporary password" required error={problem}>
          {(id) => <Input id={id} autoComplete="off" required value={pw} onChange={(e) => setPw(e.target.value)} />}
        </Field>
      </form>
    </Modal>
  );
}
