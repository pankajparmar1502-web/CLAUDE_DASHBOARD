import * as React from "react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "outline" | "ghost" | "danger" | "excel" | "pdf" | "accent";
type Size = "sm" | "md" | "lg" | "icon";

const VARIANTS: Record<Variant, string> = {
  primary: "border border-transparent bg-brand-600 text-white shadow-card hover:bg-brand-700 active:bg-brand-800",
  accent: "border border-gold-line bg-gold-soft text-[#7d5c10] hover:bg-[#f5ead0]",
  outline: "border border-ink-300 bg-white text-ink-700 shadow-card hover:border-ink-400 hover:bg-ink-50 hover:text-ink-900",
  ghost: "border border-transparent bg-transparent text-ink-600 hover:bg-ink-100 hover:text-ink-900",
  danger: "border border-transparent bg-danger text-white shadow-card hover:brightness-95",
  excel: "border border-brand-200 bg-white text-brand-700 shadow-card hover:border-brand-300 hover:bg-brand-50",
  pdf: "border border-danger/25 bg-white text-danger shadow-card hover:border-danger/40 hover:bg-danger-bg",
};

const SIZES: Record<Size, string> = {
  sm: "h-8 gap-1.5 px-3 text-[13px]",
  md: "h-9 gap-2 px-4 text-sm",
  lg: "h-11 gap-2 px-5 text-sm",
  icon: "h-9 w-9 p-0",
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "outline", size = "md", type = "button", ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(
        "inline-flex select-none items-center justify-center whitespace-nowrap rounded-input font-medium",
        "transition-[background-color,border-color,color,box-shadow,transform] duration-150",
        "active:translate-y-px",
        "disabled:pointer-events-none disabled:opacity-45 disabled:shadow-none",
        VARIANTS[variant], SIZES[size], className,
      )}
      {...props}
    />
  ),
);
Button.displayName = "Button";
