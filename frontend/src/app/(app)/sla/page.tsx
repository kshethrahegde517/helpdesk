"use client";

import { useState, type FormEvent } from "react";

import { PriorityBadge } from "@/components/badges";
import { RequireRole } from "@/components/AppShell";
import { Alert, Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Spinner, Table, Td, Th, useToast } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { useUser } from "@/lib/auth";
import { fmtMinutes, PRIORITY_LABEL } from "@/lib/format";
import type { SlaPolicy } from "@/lib/types";
import { useApi } from "@/lib/useApi";

export default function SlaPage() {
  const user = useUser();
  const { data, error, setData } = useApi<SlaPolicy[]>("/sla/policies");
  const [editing, setEditing] = useState<SlaPolicy | null>(null);
  const toast = useToast();
  const isSuper = user.role === "super_admin";

  async function reset(p: SlaPolicy) {
    try {
      setData(await api<SlaPolicy[]>(`/sla/policies/${p.priority}`, { method: "DELETE" }));
      toast("success", `${PRIORITY_LABEL[p.priority]} reset to platform default`);
    } catch (err) {
      toast("error", errorMessage(err));
    }
  }

  return (
    <RequireRole roles={["super_admin", "customer_admin"]}>
      <PageHeader
        title={isSuper ? "SLA defaults" : "SLA policies"}
        description={
          isSuper
            ? "Platform default first-response and resolution limits per priority. Companies may override them. Times are 24/7 calendar time."
            : "First-response and resolution limits per priority for your company (24/7 calendar time). Changes apply to new tickets and to tickets whose priority changes."
        }
      />
      {error && <Alert>{error}</Alert>}
      {!data ? <Spinner /> : (
        <Card bodyClassName="p-0">
          <Table>
            <thead className="bg-slate-50">
              <tr>
                <Th>Priority</Th><Th>First response</Th><Th>Resolution</Th>
                {!isSuper && <><Th>Source</Th><Th>Platform default</Th></>}
                <Th />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.map((p) => (
                <tr key={p.priority}>
                  <Td><PriorityBadge priority={p.priority} /></Td>
                  <Td className="tabular font-medium text-slate-900">{fmtMinutes(p.first_response_minutes)}</Td>
                  <Td className="tabular font-medium text-slate-900">{fmtMinutes(p.resolution_minutes)}</Td>
                  {!isSuper && (
                    <>
                      <Td>{p.source === "company" ? <Badge className="bg-brand-50 text-brand-800 ring-brand-100">Company override</Badge> : <Badge>Platform default</Badge>}</Td>
                      <Td className="tabular text-slate-500">{fmtMinutes(p.default_first_response_minutes)} / {fmtMinutes(p.default_resolution_minutes)}</Td>
                    </>
                  )}
                  <Td className="text-right whitespace-nowrap">
                    <Button size="sm" variant="ghost" onClick={() => setEditing(p)}>{isSuper ? "Edit" : "Override"}</Button>
                    {!isSuper && p.source === "company" && (
                      <Button size="sm" variant="ghost" onClick={() => void reset(p)}>Reset to default</Button>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
            SLA states: <strong>Within SLA</strong> below 75% of the limit, <strong>At Risk</strong> from 75%, <strong>Breached</strong> once the
            limit passes. Time in &quot;Pending Customer&quot; does not count toward resolution.
          </p>
        </Card>
      )}
      {editing && (
        <PolicyModal policy={editing} onClose={() => setEditing(null)} onSaved={(d) => { setData(d); setEditing(null); toast("success", "SLA policy saved"); }} />
      )}
    </RequireRole>
  );
}

type Unit = "minutes" | "hours" | "days";
const FACTOR: Record<Unit, number> = { minutes: 1, hours: 60, days: 1440 };
function split(min: number): [string, Unit] {
  if (min % 1440 === 0) return [String(min / 1440), "days"];
  if (min % 60 === 0) return [String(min / 60), "hours"];
  return [String(min), "minutes"];
}

function DurationInput({ label, value, unit, onValue, onUnit }: {
  label: string; value: string; unit: Unit; onValue: (v: string) => void; onUnit: (u: Unit) => void;
}) {
  return (
    <Field label={label} required>
      {(id) => (
        <div className="flex gap-2">
          <Input id={id} type="number" min={1} step={1} required value={value} onChange={(e) => onValue(e.target.value)} className="w-32" />
          <Select value={unit} onChange={(e) => onUnit(e.target.value as Unit)} className="w-32" aria-label={`${label} unit`}>
            <option value="minutes">minutes</option><option value="hours">hours</option><option value="days">days</option>
          </Select>
        </div>
      )}
    </Field>
  );
}

function PolicyModal({ policy, onClose, onSaved }: { policy: SlaPolicy; onClose: () => void; onSaved: (d: SlaPolicy[]) => void }) {
  const [frtV, frtU0] = split(policy.first_response_minutes);
  const [resV, resU0] = split(policy.resolution_minutes);
  const [frt, setFrt] = useState(frtV);
  const [frtU, setFrtU] = useState<Unit>(frtU0);
  const [res, setRes] = useState(resV);
  const [resU, setResU] = useState<Unit>(resU0);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const frtMin = Math.round(Number(frt) * FACTOR[frtU]);
  const resMin = Math.round(Number(res) * FACTOR[resU]);
  const invalid = !(frtMin > 0) || !(resMin > 0) ? "Enter positive durations" : resMin < frtMin ? "Resolution time must be at least the first-response time" : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (invalid) return;
    setSaving(true);
    try {
      onSaved(await api<SlaPolicy[]>(`/sla/policies/${policy.priority}`, {
        method: "PUT", body: { first_response_minutes: frtMin, resolution_minutes: resMin },
      }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={`${PRIORITY_LABEL[policy.priority]} priority SLA`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="sla" loading={saving} disabled={!!invalid}>Save</Button></>}>
      <form id="sla" onSubmit={submit} className="space-y-4">
        {(error || invalid) && <Alert>{error ?? invalid}</Alert>}
        <DurationInput label="First response within" value={frt} unit={frtU} onValue={setFrt} onUnit={setFrtU} />
        <DurationInput label="Resolve within" value={res} unit={resU} onValue={setRes} onUnit={setResU} />
      </form>
    </Modal>
  );
}
