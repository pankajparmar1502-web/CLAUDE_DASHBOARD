"use client";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";

export function SignOutButton() {
  return (
    <Button onClick={async () => { await createClient().auth.signOut(); window.location.href = "/login"; }}>
      Sign out
    </Button>
  );
}
