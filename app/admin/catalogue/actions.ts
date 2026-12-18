"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/session";
import { setCatalogueHidden } from "@/lib/catalog/library";
import { platformSchema } from "@/lib/catalog/types";

const input = z.object({ platform: platformSchema, productId: z.string().min(1).max(100), hidden: z.enum(["true", "false"]) });

/** Hide a catalogue product from search results, or show it again. */
export async function toggleHidden(form: FormData) {
  await requireStaff();
  const { platform, productId, hidden } = input.parse(Object.fromEntries(form));
  await setCatalogueHidden(platform, productId, hidden === "true");
  revalidatePath("/admin/catalogue");
}
