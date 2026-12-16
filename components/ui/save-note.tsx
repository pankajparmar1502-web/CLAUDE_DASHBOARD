"use client";
import { useCallback, useState, type ReactNode } from "react";
import { SavedFlash } from "./saved-flash";
import { chimeSaved, chimeMissed } from "@/lib/chime";

export type Note = { ok: boolean; text: string } | null;

/**
 * The one way a saved entry confirms itself, shared by every screen that takes
 * data in. Dropped in place of the useState it replaces, so each screen keeps
 * its own wording and its own note under the form, and gains the chime and the
 * green banner without a line of its own.
 *
 * Anything that saved rings and flashes; anything that failed gets the low note
 * and no banner, so a refusal is never mistaken for a success from across the
 * room.
 */
export function useSaveNote(): [Note, (n: Note) => void, ReactNode] {
  const [note, setNote] = useState<Note>(null);
  const [flash, setFlash] = useState({ token: 0, text: "" });

  const announce = useCallback((n: Note) => {
    setNote(n);
    if (!n) return;
    if (n.ok) {
      chimeSaved();
      setFlash({ token: Date.now(), text: n.text });
    } else {
      chimeMissed();
    }
  }, []);

  return [note, announce, <SavedFlash key="saved-flash" token={flash.token} text={flash.text} />];
}
