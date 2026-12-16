import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { cn } from "@/lib/utils";

/** shadcn/ui-style Button. Gold fill always carries black text (gold text on white fails contrast). */
export const buttonVariants = cva(
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 text-base font-semibold transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-5 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-[#d69b00]",
        dark: "bg-ink text-white hover:bg-black",
        outline: "border border-input bg-white text-ink hover:bg-secondary",
        ghost: "text-ink hover:bg-secondary",
        destructive: "bg-destructive text-white hover:bg-[#a50d26]",
        link: "min-h-0 px-0 text-ink underline underline-offset-4",
      },
      size: {
        default: "h-11",
        lg: "h-12 px-6 text-lg",
        sm: "h-11 px-3 text-sm",
        icon: "size-11 px-0",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export function Button({ className, variant, size, ...props }: ButtonProps) {
  return <button className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
