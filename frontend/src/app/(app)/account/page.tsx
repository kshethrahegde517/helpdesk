"use client";

import { ChangePasswordForm } from "@/components/ChangePasswordForm";
import { Card, PageHeader, useToast } from "@/components/ui";
import { useUser } from "@/lib/auth";
import { fmtDateTime, ROLE_LABEL } from "@/lib/format";

export default function AccountPage() {
  const user = useUser();
  const toast = useToast();
  const rows: [string, string][] = [
    ["Name", user.full_name],
    ["Email", user.email],
    ["Role", ROLE_LABEL[user.role]],
    ["Company", user.tenant_name ?? "Platform"],
    ...(user.support_level_name ? ([["Support level", user.support_level_name]] as [string, string][]) : []),
    ["Last sign-in", fmtDateTime(user.last_login_at)],
  ];
  return (
    <>
      <PageHeader title="My account" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Profile">
          <dl className="divide-y divide-slate-100 text-sm">
            {rows.map(([k, v]) => (
              <div key={k} className="grid grid-cols-3 gap-2 py-2">
                <dt className="text-slate-500">{k}</dt>
                <dd className="col-span-2 text-slate-900">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-xs text-slate-500">
            Contact your administrator to change your name, email or role.
          </p>
        </Card>
        <Card title="Change password">
          <ChangePasswordForm onDone={() => toast("success", "Password changed")} />
        </Card>
      </div>
    </>
  );
}
