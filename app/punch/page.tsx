import { PunchForm } from "./punch-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Punch in · Gardenium" };

/** Open without a sign-in, on purpose: staff punch from their own phones. */
export default function PunchPage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-5 px-5 py-10">
      <header className="text-center">
        <h1 className="text-xl font-semibold tracking-tight text-ink-900">Attendance</h1>
        <p className="mt-1 text-[13px] text-ink-600">
          Punch in when you reach the shop, and punch out when you leave.
        </p>
      </header>
      <PunchForm />
      <p className="text-center text-xs text-ink-500">
        Your phone&rsquo;s location is checked once, at the moment you punch, to confirm you are at the
        shop. The distance is recorded; where you are at any other time is not.
      </p>
    </main>
  );
}
