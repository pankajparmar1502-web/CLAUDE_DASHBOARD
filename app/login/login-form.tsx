"use client";
import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null); setNotice(null);
    const { error } = await createClient().auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      setError(error.message === "Invalid login credentials" ? "That email and password do not match." : error.message);
      setBusy(false);
      return;
    }
    router.replace(params.get("next") || "/dashboard");
    router.refresh();
  }

  async function forgot() {
    if (!email.trim()) { setError("Enter your email first, then press Forgot password."); return; }
    setBusy(true); setError(null);
    const { error } = await createClient().auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setBusy(false);
    if (error) setError(error.message);
    else setNotice("If that address has an account, a reset link is on its way.");
  }

  return (
    <form onSubmit={signIn} className="space-y-4">
      <div>
        <Label htmlFor="email">Email</Label>
        <Input id="email" type="email" autoComplete="username" required value={email}
          onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
      </div>
      <div>
        <Label htmlFor="password">Password</Label>
        <Input id="password" type="password" autoComplete="current-password" required value={password}
          onChange={(e) => setPassword(e.target.value)} placeholder="Your password" />
      </div>

      {error ? <p className="rounded-md bg-danger-bg px-3 py-2 text-[13px] text-danger">{error}</p> : null}
      {notice ? <p className="rounded-md bg-ok-bg px-3 py-2 text-[13px] text-ok">{notice}</p> : null}

      <Button type="submit" variant="primary" size="lg" className="w-full" disabled={busy}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        {busy ? "Signing in…" : "Sign in"}
      </Button>

      <button type="button" onClick={forgot} disabled={busy}
        className="block w-full text-center text-xs text-ink-500 underline-offset-2 hover:text-ink-800 hover:underline">
        Forgot password?
      </button>
    </form>
  );
}
