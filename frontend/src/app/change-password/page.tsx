"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { ChangePasswordForm } from "@/components/ChangePasswordForm";
import { Alert, Button, Spinner } from "@/components/ui";
import { useAuth } from "@/lib/auth";

export default function ForcedChangePasswordPage() {
  const { user, loading, logout } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
    if (!loading && user && !user.must_change_password) router.replace("/dashboard");
  }, [user, loading, router]);

  if (loading || !user) return <Spinner />;

  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-md space-y-4 rounded-lg bg-white p-6 shadow-xs ring-1 ring-slate-200">
        <h1 className="text-lg font-semibold text-slate-900">Set a new password</h1>
        <Alert kind="info">
          Your password was set by an administrator. Choose a new password to continue.
        </Alert>
        <ChangePasswordForm onDone={() => router.replace("/dashboard")} />
        <Button variant="ghost" size="sm" onClick={() => void logout()}>
          Sign out
        </Button>
      </div>
    </main>
  );
}
