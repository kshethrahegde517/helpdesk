"use client";

import { RequireRole } from "@/components/AppShell";
import { PageHeader } from "@/components/ui";
import { UsersPanel } from "@/components/UsersPanel";
import { useUser } from "@/lib/auth";

export default function UsersPage() {
  const user = useUser();
  return (
    <RequireRole roles={["super_admin", "customer_admin"]}>
      {user.role === "super_admin" ? (
        <>
          <PageHeader title="Platform admins" description="Super Admins manage customer companies and platform settings." />
          <UsersPanel scope={{ kind: "platform" }} />
        </>
      ) : (
        <>
          <PageHeader title="Users" description="Manage your company's admins, support agents and customer users." />
          <UsersPanel scope={{ kind: "tenant" }} />
        </>
      )}
    </RequireRole>
  );
}
