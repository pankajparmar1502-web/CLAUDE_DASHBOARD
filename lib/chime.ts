/**
 * A short two-note chime for a successful entry.
 *
 * Packing runs with the screen out of reach, so a saved return or cancellation
 * has to be audible as well as visible. The notes are synthesised rather than
 * loaded from a file: no asset to ship, and nothing to wait for before it
 * sounds. Browsers only allow audio after a gesture, and every call here comes
 * straight out of a button click, so the context is allowed to start.
 */

type Ctor = typeof AudioContext;
let ctx: AudioContext | null = null;

function context(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const C: Ctor | undefined =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: Ctor }).webkitAudioContext;
  if (!C) return null;
  try {
    if (!ctx) ctx = new C();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function note(c: AudioContext, hz: number, at: number, seconds: number, peak: number) {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(hz, at);
  // A rounded envelope, so the note arrives as a chime rather than a click.
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
  osc.connect(gain).connect(c.destination);
  osc.start(at);
  osc.stop(at + seconds + 0.02);
}

/** Two rising notes: something was saved. */
export function chimeSaved() {
  const c = context();
  if (!c) return;
  const now = c.currentTime;
  note(c, 880, now, 0.1, 0.16);
  note(c, 1318.5, now + 0.09, 0.16, 0.14);
}

/** One low note: nothing was saved. */
export function chimeMissed() {
  const c = context();
  if (!c) return;
  const now = c.currentTime;
  note(c, 300, now, 0.22, 0.12);
}
