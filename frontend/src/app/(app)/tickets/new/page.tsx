"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { RequireRole } from "@/components/AppShell";
import { FilePicker, validateFiles } from "@/components/FilePicker";
import { Alert, Button, Card, Field, Input, PageHeader, Select, Spinner, Textarea, useToast } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { PRIORITIES, PRIORITY_LABEL } from "@/lib/format";
import type { CatalogNode, Priority, TicketDetail } from "@/lib/types";
import { useApi } from "@/lib/useApi";

export default function NewTicketPage() {
  return (
    <RequireRole roles={["customer_user", "customer_admin"]}>
      <NewTicket />
    </RequireRole>
  );
}

function NewTicket() {
  const router = useRouter();
  const toast = useToast();
  const modules = useApi<CatalogNode[]>("/catalog/modules");
  const categories = useApi<CatalogNode[]>("/catalog/categories");
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [moduleId, setModuleId] = useState("");
  const [submoduleId, setSubmoduleId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [subcategoryId, setSubcategoryId] = useState("");
  const [priority, setPriority] = useState<Priority>("medium");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const selModule = modules.data?.find((m) => String(m.id) === moduleId);
  const category = categories.data?.find((c) => String(c.id) === categoryId);
  const fileError = validateFiles(files);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (fileError) return;
    setSaving(true);
    setError(null);
    const form = new FormData();
    form.set("subject", subject);
    form.set("description", description);
    form.set("module_id", moduleId);
    if (submoduleId) form.set("submodule_id", submoduleId);
    form.set("category_id", categoryId);
    if (subcategoryId) form.set("subcategory_id", subcategoryId);
    form.set("priority", priority);
    files.forEach((f) => form.append("files", f));
    try {
      const t = await api<TicketDetail>("/tickets", { method: "POST", form });
      toast("success", `Ticket ${t.code} created`);
      router.push(`/tickets/${t.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  if (!modules.data || !categories.data) return modules.error || categories.error ? <Alert>{modules.error ?? categories.error}</Alert> : <Spinner />;
  const noCatalog = modules.data.length === 0 || categories.data.length === 0;

  return (
    <>
      <PageHeader title="New ticket" description="Describe the problem and we'll get back to you." />
      <Card className="max-w-3xl">
        {noCatalog ? (
          <Alert kind="info">
            No {modules.data.length === 0 ? "modules" : "categories"} are configured yet. Ask your company administrator to set them up.
          </Alert>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            {error && <Alert>{error}</Alert>}
            <Field label="Subject" required>
              {(id) => <Input id={id} required minLength={3} maxLength={255} value={subject} onChange={(e) => setSubject(e.target.value)} />}
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Module" required>
                {(id) => (
                  <Select id={id} required value={moduleId} onChange={(e) => { setModuleId(e.target.value); setSubmoduleId(""); }}>
                    <option value="">Select a module…</option>
                    {modules.data!.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </Select>
                )}
              </Field>
              <Field label="Submodule">
                {(id) => (
                  <Select id={id} value={submoduleId} onChange={(e) => setSubmoduleId(e.target.value)} disabled={!selModule?.children.length}>
                    <option value="">{selModule?.children.length ? "Optional…" : "None available"}</option>
                    {selModule?.children.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </Select>
                )}
              </Field>
              <Field label="Category" required>
                {(id) => (
                  <Select id={id} required value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setSubcategoryId(""); }}>
                    <option value="">Select a category…</option>
                    {categories.data!.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </Select>
                )}
              </Field>
              <Field label="Subcategory">
                {(id) => (
                  <Select id={id} value={subcategoryId} onChange={(e) => setSubcategoryId(e.target.value)} disabled={!category?.children.length}>
                    <option value="">{category?.children.length ? "Optional…" : "None available"}</option>
                    {category?.children.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </Select>
                )}
              </Field>
              <Field label="Priority" required>
                {(id) => (
                  <Select id={id} value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
                    {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
                  </Select>
                )}
              </Field>
            </div>
            <Field label="Description" required>
              {(id) => (
                <Textarea id={id} required rows={8} maxLength={20000} value={description} onChange={(e) => setDescription(e.target.value)}
                  placeholder="What happened, what you expected, steps to reproduce…" />
              )}
            </Field>
            <div>
              <FilePicker files={files} onChange={setFiles} />
              {fileError && <p className="mt-1 text-xs text-red-600">{fileError}</p>}
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <Button variant="secondary" onClick={() => router.back()}>Cancel</Button>
              <Button type="submit" loading={saving} disabled={!!fileError}>Submit ticket</Button>
            </div>
          </form>
        )}
      </Card>
    </>
  );
}
