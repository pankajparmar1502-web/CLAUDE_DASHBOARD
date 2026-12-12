import { Suspense } from "react";
import Image from "next/image";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in — Gardenium Dispatch Desk" };

export default function LoginPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-brand-900 px-4 py-10">
      <div className="w-full max-w-sm">
        {/* The full lockup, tagline and all — this is the one screen with the
            room to show it, and the first thing anyone sees each morning. */}
        <div className="mb-7 flex flex-col items-center text-center">
          <Image
            src="/gardenium-logo.png" alt="Gardenium" width={560} height={593} priority
            className="h-auto w-56 rounded-card shadow-pop"
          />
          <div className="mt-4 text-[10px] font-medium uppercase tracking-[0.24em] text-brand-300">Dispatch Desk</div>
        </div>
        <div className="rounded-card bg-white p-7 shadow-pop">
          <Suspense fallback={<div className="h-56" />}>
            <LoginForm />
          </Suspense>
        </div>
        <p className="mt-5 text-center text-[11px] text-brand-300/60">
          Staff access only. Accounts are created by an administrator.
        </p>
      </div>
    </div>
  );
}
