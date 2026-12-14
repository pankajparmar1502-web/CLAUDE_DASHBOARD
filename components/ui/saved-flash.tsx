"use client";
import { useEffect, useState } from "react";

/**
 * The confirmation for an entry that saved.
 *
 * The note under the form says what happened in detail; this says that it
 * happened at all, loudly enough to read from a step back. It blinks three
 * times and then clears itself, so nothing has to be dismissed by hand while
 * the next tracking number is being typed.
 */
export function SavedFlash({ token, text }: { token: number; text: string }) {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (!token) return;
    setShown(true);
    const t = setTimeout(() => setShown(false), 2600);
    return () => clearTimeout(t);
  }, [token]);

  if (!shown) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-3 z-50 flex justify-center px-4 sm:top-5"
    >
      <div className="flash-blink flex max-w-[92vw] items-center gap-2.5 rounded-full bg-ok px-5 py-2.5 text-[14px] font-semibold text-white shadow-lg">
        <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0" aria-hidden="true">
          <path
            d="M4 10.5l4 4 8-9"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span className="truncate">{text}</span>
      </div>
    </div>
  );
}
