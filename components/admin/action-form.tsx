"use client";

import { useActionState } from "react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface ActionState {
  ok?: string;
  error?: string;
}

interface Props {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
  children?: React.ReactNode;
  submit: string;
  variant?: ButtonProps["variant"];
  className?: string;
  /** Inline layout: fields and button on one row. */
  inline?: boolean;
}

/** Form for an admin server action, with a pending state and the result message. */
export function ActionForm({ action, children, submit, variant, className, inline }: Props) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className={cn(inline ? "flex flex-wrap items-end gap-2" : "space-y-2", className)}>
      {children}
      <Button type="submit" size="sm" variant={variant} disabled={pending}>
        {pending ? "Saving…" : submit}
      </Button>
      {state.ok ? (
        <p role="status" className="w-full text-sm text-green-700">
          {state.ok}
        </p>
      ) : null}
      {state.error ? <p className="w-full text-sm font-medium text-destructive">{state.error}</p> : null}
    </form>
  );
}

export const field = "h-9 rounded-xl border border-input bg-white px-2 text-sm";
