"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { DomainError } from "@/server/shared/errors";
import { saveVatTerms } from "@/server/vat/service";

/** Saves what a lender said about its VAT finance. The service checks every value. */
export async function saveVat(lenderId: number, input: unknown): Promise<{ error?: string; saved?: boolean }> {
  const actor = await requireActor("lender.manage");
  const lender = z.number().int().positive().safeParse(lenderId);
  if (!lender.success) return { error: "NOT_FOUND" };
  try {
    await saveVatTerms(await getDb(), { lenderId: lender.data, input, actor });
  } catch (error) {
    if (error instanceof DomainError) return { error: error.code };
    throw error;
  }
  revalidatePath("/lenders/vat");
  return { saved: true };
}
