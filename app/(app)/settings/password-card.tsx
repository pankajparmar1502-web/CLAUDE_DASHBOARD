"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { useSaveNote } from "@/components/ui/save-note";

export function PasswordCard() {
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote, flash] = useSaveNote();

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) { setNote({ ok: false, text: "Use at least 8 characters." }); return; }
    if (password !== again) { setNote({ ok: false, text: "The two passwords do not match." }); return; }
    setBusy(true); setNote(null);
    const { error } = await createClient().auth.updateUser({ password });
    setBusy(false);
    if (error) setNote({ ok: false, text: error.message });
    else { setNote({ ok: true, text: "Password saved." }); setPassword(""); setAgain(""); }
  }

  return (
    <form onSubmit={save} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="np">New password</Label>
          <Input id="np" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="np2">Type it again</Label>
          <Input id="np2" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
        </div>
      </div>
      {flash}
      {note ? (
        <p className={note.ok ? "text-[13px] text-ok" : "text-[13px] text-danger"}>{note.text}</p>
      ) : null}
      <Button type="submit" variant="primary" disabled={busy || !password}>
        {busy ? "Saving…" : "Save password"}
      </Button>
    </form>
  );
}
