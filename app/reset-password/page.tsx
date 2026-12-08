import { ResetForm } from "./reset-form";
export const metadata = { title: "Set a new password — Gardenium" };

export default function ResetPasswordPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-brand-950 px-4">
      <div className="w-full max-w-sm rounded-card bg-white p-6 shadow-lg">
        <h1 className="text-base font-semibold text-ink-900">Set a new password</h1>
        <p className="mt-1 mb-4 text-[13px] text-ink-500">Choose a password you will remember. It signs you in straight away.</p>
        <ResetForm />
      </div>
    </div>
  );
}
