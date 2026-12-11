import { Suspense } from "react";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in — Gardenium Dispatch Desk" };

export default function LoginPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-brand-900 px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-7 text-center">
          <div className="text-[19px] font-semibold tracking-[0.2em] text-white">GARDENIUM</div>
          <div className="mt-1 text-[10px] font-medium uppercase tracking-[0.24em] text-brand-300">Dispatch Desk</div>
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
