"use client";

import { ArrowLeft, Download, Lock, Paperclip } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { PriorityBadge, SlaBadge, SlaClock, StatusBadge } from "@/components/badges";
import { RequireRole } from "@/components/AppShell";
import { FilePicker, validateFiles } from "@/components/FilePicker";
import { describeActivity } from "@/components/ticket/activity";
import { EditTicketModal, EscalateModal } from "@/components/ticket/modals";
import { Alert, Badge, Button, Card, cn, Field, Select, Spinner, Tabs, Textarea, useToast } from "@/components/ui";
import { api, downloadFile, errorMessage } from "@/lib/api";
import { useUser } from "@/lib/auth";
import { fmtBytes, fmtDateTime, ROLE_LABEL, STATUS_LABEL } from "@/lib/format";
import type { Attachment, MessageKind, TicketDetail, TicketStatus, User } from "@/lib/types";
import { useApi } from "@/lib/useApi";

export default function TicketPage() {
  return (
    <RequireRole roles={["customer_admin", "support_agent", "customer_user"]}>
      <TicketView />
    </RequireRole>
  );
}

function AttachmentList({ items }: { items: Attachment[] }) {
  const toast = useToast();
  if (items.length === 0) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-2">
      {items.map((a) => (
        <li key={a.id}>
          <button
            onClick={() => downloadFile(`/attachments/${a.id}`).catch((e) => toast("error", errorMessage(e)))}
            className="inline-flex items-center gap-1.5 rounded-md bg-white px-2 py-1 text-xs text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
            title={`Uploaded by ${a.uploaded_by_name}`}
          >
            <Paperclip className="size-3.5" aria-hidden />
            {a.original_filename}
            <span className="text-slate-400">{fmtBytes(a.size_bytes)}</span>
            <Download className="size-3.5 text-slate-400" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}

function TicketView() {
  const { id } = useParams<{ id: string }>();
  const user = useUser();
  const router = useRouter();
  const toast = useToast();
  const { data: t, error, setData } = useApi<TicketDetail>(`/tickets/${id}`);
  const support = user.role !== "customer_user";
  const [tab, setTab] = useState<"conversation" | "history">("conversation");
  const [editing, setEditing] = useState(false);
  const [escalating, setEscalating] = useState(false);

  /** Apply an action's result. A null result means the ticket left this user's view. */
  const apply = (result: TicketDetail | null, message: string) => {
    toast("success", message);
    if (result) setData(result);
    else router.push("/tickets");
  };

  if (error) {
    return (
      <div className="space-y-3">
        <Alert>{error}</Alert>
        <Link href="/tickets" className="text-sm text-brand-700 hover:underline">Back to tickets</Link>
      </div>
    );
  }
  if (!t) return <Spinner />;

  return (
    <>
      <Link href="/tickets" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft className="size-4" /> Tickets
      </Link>
      <div className="mb-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm text-slate-500">{t.code}</span>
          <StatusBadge status={t.status} />
          <PriorityBadge priority={t.priority} />
          {t.status !== "closed" && <SlaBadge state={t.sla.state} />}
          {t.escalation_count > 0 && support && (
            <Badge className="bg-rose-50 text-rose-800 ring-rose-200">Escalated ×{t.escalation_count}</Badge>
          )}
        </div>
        <h1 className="mt-1 text-xl font-semibold text-slate-900">{t.subject}</h1>
        <p className="mt-0.5 text-sm text-slate-500">
          Opened by {t.created_by.name} · {fmtDateTime(t.created_at)}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Description">
            <p className="text-sm whitespace-pre-wrap text-slate-800">{t.description}</p>
            <AttachmentList items={t.attachments} />
          </Card>

          <Tabs
            tabs={[
              { value: "conversation", label: `Conversation (${t.messages.length})` },
              { value: "history", label: "Activity history" },
            ]}
            value={tab}
            onChange={setTab}
          />

          {tab === "conversation" ? (
            <div className="space-y-3">
              {t.messages.length === 0 && <p className="text-sm text-slate-500">No replies yet.</p>}
              {t.messages.map((m) => {
                const note = m.kind === "internal_note";
                return (
                  <article
                    key={m.id}
                    className={cn(
                      "rounded-lg p-4 ring-1",
                      note ? "bg-amber-50 ring-amber-200" : m.is_support ? "bg-brand-50/50 ring-brand-100" : "bg-white ring-slate-200",
                    )}
                  >
                    <header className="mb-1.5 flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-medium text-slate-900">{m.author.name}</span>
                      <span className="text-xs text-slate-500">{m.is_support ? "Support" : ROLE_LABEL[m.author_role]}</span>
                      {note && (
                        <Badge className="bg-amber-100 text-amber-900 ring-amber-300">
                          <Lock className="size-3" aria-hidden /> Internal note
                        </Badge>
                      )}
                      <time className="ml-auto text-xs text-slate-500">{fmtDateTime(m.created_at)}</time>
                    </header>
                    {m.body && <p className="text-sm whitespace-pre-wrap text-slate-800">{m.body}</p>}
                    <AttachmentList items={m.attachments} />
                  </article>
                );
              })}
              {(t.actions.can_reply || t.actions.can_add_note) ? (
                <Composer ticket={t} onPosted={(r) => apply(r, "Message posted")} />
              ) : (
                <Alert kind="info">
                  {t.status === "closed"
                    ? "This ticket is closed. Reopen it to continue the conversation."
                    : "This ticket is resolved. Reopen it if the issue persists."}
                </Alert>
              )}
            </div>
          ) : (
            <Card bodyClassName="p-0">
              <ol className="divide-y divide-slate-100">
                {t.activities.map((a) => (
                  <li key={a.id} className="flex flex-wrap gap-x-2 px-4 py-2.5 text-sm">
                    <span className="font-medium text-slate-900">{a.actor?.name ?? "System"}</span>
                    <span className="text-slate-700">{describeActivity(a)}</span>
                    {a.is_internal && <Lock className="size-3.5 self-center text-amber-600" aria-label="Internal" />}
                    <time className="ml-auto text-xs text-slate-500">{fmtDateTime(a.created_at)}</time>
                    {typeof a.details.comment === "string" && (
                      <p className="w-full text-xs text-slate-600">“{a.details.comment}”</p>
                    )}
                    {a.action === "escalated" && typeof a.details.reason === "string" && (
                      <p className="w-full text-xs text-slate-600">Reason: {a.details.reason}</p>
                    )}
                  </li>
                ))}
              </ol>
            </Card>
          )}
        </div>

        <aside className="space-y-4">
          {t.status !== "closed" && (
            <Card title="SLA">
              <div className="space-y-3">
                <SlaClock label="First response" state={t.sla.response_state} dueAt={t.sla.response_due_at}
                  completed={t.sla.response_completed} completedAt={t.first_response_at} targetMinutes={t.sla.response_minutes}
                  />
                <SlaClock label="Resolution" state={t.sla.resolution_state} dueAt={t.sla.resolution_due_at}
                  completed={t.sla.resolution_completed} completedAt={t.resolved_at} paused={t.sla.paused}
                  targetMinutes={t.sla.resolution_minutes} />
              </div>
            </Card>
          )}

          {(t.actions.status_transitions.length > 0 || t.actions.can_assign || t.actions.can_escalate || t.actions.can_edit) && (
            <Card title="Actions">
              <div className="space-y-4">
                {t.actions.status_transitions.length > 0 && (
                  <StatusAction ticket={t} customer={!support} onDone={(r, s) => apply(r, `Status changed to ${STATUS_LABEL[s]}`)} />
                )}
                {t.actions.can_assign && (
                  <AssignAction ticket={t} user={user} onDone={(r, msg) => apply(r, msg)} />
                )}
                <div className="flex flex-wrap gap-2">
                  {t.actions.can_escalate && <Button variant="secondary" onClick={() => setEscalating(true)}>Escalate…</Button>}
                  {t.actions.can_edit && <Button variant="secondary" onClick={() => setEditing(true)}>Edit details…</Button>}
                </div>
              </div>
            </Card>
          )}

          <Card title="Details">
            <dl className="space-y-2 text-sm">
              {[
                ["Requester", t.created_by.name],
                ["Module", t.submodule ? `${t.module.name} › ${t.submodule.name}` : t.module.name],
                ["Category", t.subcategory ? `${t.category.name} › ${t.subcategory.name}` : t.category.name],
                ["Assignee", t.assigned_to?.name ?? "Unassigned"],
                ...(support ? [["Support level", t.support_level?.name ?? "—"]] : []),
                ["Created", fmtDateTime(t.created_at)],
                ["Last updated", fmtDateTime(t.updated_at)],
                ["First response", fmtDateTime(t.first_response_at)],
                ["Resolved", fmtDateTime(t.resolved_at)],
                ...(t.closed_at ? [["Closed", fmtDateTime(t.closed_at)]] : []),
              ].map(([k, v]) => (
                <div key={k} className="grid grid-cols-5 gap-2">
                  <dt className="col-span-2 text-slate-500">{k}</dt>
                  <dd className="col-span-3 text-slate-900">{v}</dd>
                </div>
              ))}
            </dl>
          </Card>

          {support && t.escalations.length > 0 && (
            <Card title="Escalation history">
              <ol className="space-y-3 text-sm">
                {t.escalations.map((e) => (
                  <li key={e.id} className="border-l-2 border-rose-300 pl-3">
                    <div className="text-xs text-slate-500">{fmtDateTime(e.created_at)} · by {e.escalated_by.name}</div>
                    <div className="text-slate-800">
                      {e.from_assignee?.name ?? "Unassigned"}{e.from_level ? ` (${e.from_level.name})` : ""} →{" "}
                      {e.to_assignee?.name ?? "level queue"}{e.to_level ? ` (${e.to_level.name})` : ""}
                    </div>
                    <div className="text-xs text-slate-600">Reason: {e.reason}</div>
                  </li>
                ))}
              </ol>
            </Card>
          )}
        </aside>
      </div>

      {editing && (
        <EditTicketModal ticket={t} onClose={() => setEditing(false)} onSaved={(r) => { setEditing(false); setData(r); toast("success", "Ticket updated"); }} />
      )}
      {escalating && (
        <EscalateModal ticket={t} onClose={() => setEscalating(false)} onSaved={(r) => { setEscalating(false); apply(r, "Ticket escalated"); }} />
      )}
    </>
  );
}

function Composer({ ticket, onPosted }: { ticket: TicketDetail; onPosted: (r: TicketDetail | null) => void }) {
  const [kind, setKind] = useState<MessageKind>(ticket.actions.can_reply ? "reply" : "internal_note");
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const fileError = validateFiles(files);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (fileError) return;
    if (!body.trim() && files.length === 0) {
      setError("Write a message or attach a file");
      return;
    }
    setSaving(true);
    setError(null);
    const form = new FormData();
    form.set("body", body);
    form.set("kind", kind);
    files.forEach((f) => form.append("files", f));
    try {
      const r = await api<TicketDetail | null>(`/tickets/${ticket.id}/messages`, { method: "POST", form });
      setBody("");
      setFiles([]);
      onPosted(r);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const note = kind === "internal_note";
  return (
    <form onSubmit={submit} className={cn("rounded-lg p-4 ring-1", note ? "bg-amber-50 ring-amber-200" : "bg-white ring-slate-200")}>
      {ticket.actions.can_add_note && (
        <div className="mb-2 flex gap-1" role="radiogroup" aria-label="Message type">
          {ticket.actions.can_reply && (
            <Button size="sm" variant={!note ? "primary" : "ghost"} onClick={() => setKind("reply")} aria-pressed={!note}>Public reply</Button>
          )}
          <Button size="sm" variant={note ? "primary" : "ghost"} onClick={() => setKind("internal_note")} aria-pressed={note}
            icon={<Lock className="size-3.5" />}>Internal note</Button>
        </div>
      )}
      {error && <div className="mb-2"><Alert>{error}</Alert></div>}
      <Textarea
        aria-label={note ? "Internal note" : "Reply"}
        rows={4}
        maxLength={20000}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder={note ? "Visible to support staff only…" : "Write a reply…"}
      />
      <div className="mt-2 flex flex-wrap items-start justify-between gap-2">
        <div>
          <FilePicker files={files} onChange={setFiles} />
          {fileError && <p className="mt-1 text-xs text-red-600">{fileError}</p>}
        </div>
        <Button type="submit" loading={saving} disabled={!!fileError}>{note ? "Add note" : "Send reply"}</Button>
      </div>
    </form>
  );
}

function StatusAction({ ticket, customer, onDone }: {
  ticket: TicketDetail; customer: boolean; onDone: (r: TicketDetail | null, s: TicketStatus) => void;
}) {
  const toast = useToast();
  const options = ticket.actions.status_transitions;
  const [status, setStatus] = useState<TicketStatus>(options[0]);
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const r = await api<TicketDetail | null>(`/tickets/${ticket.id}/status`, {
        method: "POST", body: { status, comment: comment || null },
      });
      setComment("");
      onDone(r, status);
    } catch (err) {
      toast("error", errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const label = (s: TicketStatus) =>
    customer ? (s === "closed" ? "Confirm resolved & close" : s === "reopened" ? "Reopen ticket" : STATUS_LABEL[s]) : STATUS_LABEL[s];

  return (
    <form onSubmit={submit} className="space-y-2">
      <Field label={customer ? "Resolution" : "Change status"}>
        {(id) => (
          <Select id={id} value={status} onChange={(e) => setStatus(e.target.value as TicketStatus)}>
            {options.map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </Select>
        )}
      </Field>
      <Textarea aria-label="Comment (optional)" rows={2} maxLength={2000} placeholder={status === "reopened" ? "Why are you reopening? (optional)" : "Comment (optional)"}
        value={comment} onChange={(e) => setComment(e.target.value)} className="min-h-0" />
      <Button type="submit" size="sm" loading={saving}>{label(status)}</Button>
    </form>
  );
}

function AssignAction({ ticket, user, onDone }: {
  ticket: TicketDetail; user: User; onDone: (r: TicketDetail | null, msg: string) => void;
}) {
  const toast = useToast();
  const agents = useApi<User[]>("/users/agents");
  const [assignee, setAssignee] = useState("");
  const [saving, setSaving] = useState(false);

  async function assign(id: number | null) {
    setSaving(true);
    try {
      const r = await api<TicketDetail | null>(`/tickets/${ticket.id}/assign`, { method: "POST", body: { assignee_id: id } });
      setAssignee("");
      const who = id === null ? null : agents.data?.find((a) => a.id === id)?.full_name;
      onDone(r, id === null ? "Ticket unassigned" : `Assigned to ${who ?? "agent"}`);
    } catch (err) {
      toast("error", errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const options = (agents.data ?? []).filter((a) => a.id !== ticket.assigned_to?.id);
  return (
    <div className="space-y-2">
      <Field label={ticket.assigned_to ? "Reassign" : "Assign"}>
        {(id) => (
          <div className="flex gap-2">
            <Select id={id} value={assignee} onChange={(e) => setAssignee(e.target.value)}>
              <option value="">Select agent…</option>
              {options.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.full_name}{a.id === user.id ? " (me)" : ""}{a.support_level_name ? ` · ${a.support_level_name}` : ""}
                </option>
              ))}
            </Select>
            <Button size="sm" disabled={!assignee} loading={saving} onClick={() => void assign(Number(assignee))}>Assign</Button>
          </div>
        )}
      </Field>
      <div className="flex flex-wrap gap-2">
        {user.role === "support_agent" && ticket.assigned_to?.id !== user.id && (
          <Button size="sm" variant="secondary" disabled={saving} onClick={() => void assign(user.id)}>Assign to me</Button>
        )}
        {ticket.actions.can_unassign && (
          <Button size="sm" variant="ghost" disabled={saving} onClick={() => void assign(null)}>Unassign</Button>
        )}
      </div>
    </div>
  );
}
