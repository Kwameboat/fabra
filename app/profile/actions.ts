"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { AccountError, deleteAccount } from "@/lib/account/service";
import { addressSchema } from "@/lib/addresses/schema";
import { createAddress, deleteAddress, setDefaultAddress } from "@/lib/addresses/service";
import { requireUser } from "@/lib/auth/session";
import { db, schema } from "@/lib/db";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface FormState {
  error?: string;
  ok?: boolean;
}

const id = z.string().uuid();

export async function signOut() {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/");
}

export async function setWhatsAppOptIn(formData: FormData) {
  const user = await requireUser("/profile");
  await db
    .update(schema.users)
    .set({ whatsappOptIn: formData.get("optIn") === "on", updatedAt: new Date() })
    .where(eq(schema.users.id, user.id));
  revalidatePath("/profile");
}

export async function addAddress(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser("/profile");
  const parsed = addressSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the address." };
  await createAddress(user.id, parsed.data, formData.get("isDefault") === "on");
  revalidatePath("/profile");
  return { ok: true };
}

export async function removeAddress(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser("/profile");
  const parsed = id.safeParse(formData.get("id"));
  if (!parsed.success) return {};
  const ok = await deleteAddress(user.id, parsed.data);
  revalidatePath("/profile");
  return ok ? { ok: true } : { error: "That address is used by an order, so we keep it until the order is done." };
}

export async function makeDefaultAddress(formData: FormData) {
  const user = await requireUser("/profile");
  const parsed = id.safeParse(formData.get("id"));
  if (parsed.success) await setDefaultAddress(user.id, parsed.data);
  revalidatePath("/profile");
}

export async function deleteMyAccount(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser("/profile");
  if (String(formData.get("confirm") ?? "").trim().toUpperCase() !== "DELETE") return { error: "Type DELETE to confirm." };
  try {
    await deleteAccount(user.id);
  } catch (err) {
    if (err instanceof AccountError) return { error: err.message };
    throw err;
  }
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/?deleted=1");
}
