"use client";

import { useActionState, useState } from "react";
import { AddressFields } from "@/components/address/address-fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addAddress, deleteMyAccount, removeAddress, type FormState } from "./actions";

export function AddAddressForm({ defaultPhone }: { defaultPhone: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<FormState, FormData>(async (prev, fd) => {
    const res = await addAddress(prev, fd);
    if (res.ok) setOpen(false);
    return res;
  }, {});
  if (!open) {
    return (
      <Button type="button" variant="outline" className="w-full" onClick={() => setOpen(true)}>
        Add an address
      </Button>
    );
  }
  return (
    <form action={action} className="space-y-3">
      <div className="grid gap-1">
        <Label htmlFor="label">Name it (optional)</Label>
        <Input id="label" name="label" placeholder="Home, Shop…" />
      </div>
      <AddressFields defaultPhone={defaultPhone} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="isDefault" className="size-5 accent-ink" /> Use as my default
      </label>
      {state.error ? <p className="text-sm font-medium text-destructive">{state.error}</p> : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          Save address
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function RemoveAddressButton({ id }: { id: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(removeAddress, {});
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <Button type="submit" variant="link" size="sm" className="h-auto px-0 text-destructive" disabled={pending}>
        Remove
      </Button>
      {state.error ? <p className="text-xs text-destructive">{state.error}</p> : null}
    </form>
  );
}

export function DeleteAccountForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(deleteMyAccount, {});
  return (
    <form action={action} className="space-y-2">
      <Label htmlFor="confirm">Type DELETE to delete your account</Label>
      <Input id="confirm" name="confirm" autoComplete="off" />
      {state.error ? <p className="text-sm font-medium text-destructive">{state.error}</p> : null}
      <Button type="submit" variant="destructive" className="w-full" disabled={pending}>
        Delete my account
      </Button>
    </form>
  );
}
