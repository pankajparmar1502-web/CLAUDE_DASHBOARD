import * as React from "react";
import { cn } from "@/lib/utils";

const base =
  "h-9 w-full rounded-input border border-ink-300 bg-white px-3 text-sm text-ink-900 " +
  "placeholder:text-ink-400 transition-[border-color,box-shadow] duration-150 " +
  "hover:border-ink-400 " +
  "focus:border-brand-500 focus:outline-none focus:ring-[3px] focus:ring-brand-500/15 " +
  "disabled:cursor-not-allowed disabled:bg-ink-100 disabled:opacity-60";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...p }, ref) => <input ref={ref} className={cn(base, className)} {...p} />,
);
Input.displayName = "Input";

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, ...p }, ref) => <select ref={ref} className={cn(base, "cursor-pointer pr-8", className)} {...p} />,
);
Select.displayName = "Select";

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...p }, ref) => <textarea ref={ref} className={cn(base, "h-auto min-h-20 py-2 leading-relaxed", className)} {...p} />,
);
Textarea.displayName = "Textarea";

export function Label({ className, ...p }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("mb-1.5 block text-xs font-medium text-ink-600", className)} {...p} />;
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <Label>{label}</Label>
      {children}
      {hint ? <p className="mt-1.5 text-xs text-ink-500">{hint}</p> : null}
    </div>
  );
}
