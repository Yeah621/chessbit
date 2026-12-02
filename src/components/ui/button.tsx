import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex select-none items-center justify-center gap-2 whitespace-nowrap text-sm font-semibold transition-all duration-150 disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        // The design's green "keycap": it presses in on click.
        default:
          "bg-[var(--fl)] text-white shadow-[0_2px_0_color-mix(in_srgb,var(--fl)_55%,#000)] hover:brightness-110 active:translate-y-0.5 active:shadow-none",
        outline: "border border-[var(--p3)] bg-[var(--pn)] text-[var(--tx)] hover:bg-[var(--p2)]",
        ghost: "text-[var(--mu)] hover:bg-[var(--p2)] hover:text-[var(--tx)]",
        subtle: "bg-[var(--p3)] text-[var(--tx)] hover:brightness-95",
        danger: "bg-[var(--danger)] text-white hover:opacity-90",
      },
      size: {
        default: "h-10 rounded-[10px] px-4",
        sm: "h-8 rounded-[8px] px-3 text-[13px]",
        lg: "h-11 rounded-[12px] px-6 text-[15px]",
        icon: "h-9 w-9 rounded-[10px]",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };
