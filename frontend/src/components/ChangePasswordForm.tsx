"use client";

import { useState, type FormEvent } from "react";

import { Alert, Button, Field, Input } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { User } from "@/lib/types";

export function passwordProblem(pw: string): string | null {
  if (pw.length < 8) return "At least 8 characters";
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return "Must contain a letter and a digit";
  if (new TextEncoder().encode(pw).length > 72) return "Too long";
  return null;
}

export function ChangePasswordForm({ onDone }: { onDone: (u: User) => void }) {
  const { setUser } = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const problem = next ? passwordProblem(next) : null;
  const mismatch = confirm && confirm !== next ? "Passwords do not match" : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (problem || mismatch) return;
    setSaving(true);
    setError(null);
    try {
      const u = await api<User>("/auth/change-password", {
        method: "POST",
        body: { current_password: current, new_password: next },
      });
      setUser(u);
      setCurrent("");
      setNext("");
      setConfirm("");
      onDone(u);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {error && <Alert>{error}</Alert>}
      <Field label="Current password" required>
        {(id) => (
          <Input id={id} type="password" autoComplete="current-password" required value={current}
            onChange={(e) => setCurrent(e.target.value)} />
        )}
      </Field>
      <Field label="New password" required hint="At least 8 characters, with a letter and a digit." error={problem}>
        {(id) => (
          <Input id={id} type="password" autoComplete="new-password" required value={next}
            onChange={(e) => setNext(e.target.value)} />
        )}
      </Field>
      <Field label="Confirm new password" required error={mismatch}>
        {(id) => (
          <Input id={id} type="password" autoComplete="new-password" required value={confirm}
            onChange={(e) => setConfirm(e.target.value)} />
        )}
      </Field>
      <Button type="submit" loading={saving} disabled={!!problem || !!mismatch || !current || !next}>
        Change password
      </Button>
    </form>
  );
}
