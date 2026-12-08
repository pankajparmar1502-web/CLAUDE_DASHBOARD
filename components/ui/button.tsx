import * as React from "react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "outline" | "ghost" | "danger" | "excel" | "pdf";
type Size = "sm" | "md" | "lg" | "icon";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-brand-700 text-white hover:bg-brand-800 border border-transparent shadow-sm",
  outline: "bg-white text-ink-700 border border-ink-300 hover:bg-ink-100 hover:text-ink-900",
  ghost: "bg-transparent text-ink-600 border border-transparent hover:bg-ink-100 hover:text-ink-900",
  danger: "bg-danger text-white hover:brightness-95 border border-transparent shadow-sm",
  excel: "bg-white text-brand-700 border border-brand-300 hover:bg-brand-50",
  pdf: "bg-white text-danger border border-danger/35 hover:bg-danger-bg",
};
const SIZES: Record<Size, string> = {
  sm: "h-8 px-3 text-[13px] gap-1.5",
  md: "h-9 px-4 text-sm gap-2",
  lg: "h-11 px-5 text-sm gap-2",
  icon: "h-8 w-8 p-0",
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
        "inline-flex items-center justify-center rounded-md font-medium whitespace-nowrap transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 focus-visible:ring-offset-1",
        "disabled:pointer-events-none disabled:opacity-50",
        VARIANTS[variant], SIZES[size], className,
      )}
      {...props}
    />
  ),
);
Button.displayName = "Button";
