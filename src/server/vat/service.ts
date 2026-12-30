import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { dayOf } from "@/domain/eligibility";
import type { VatTerms } from "@/domain/vat";
import type { Db, Tx } from "../db/client";
import { lenders, vatProducts } from "../db/schema";
import type { Actor } from "../shared/actor";
import { audit } from "../shared/audit";
import { DomainError } from "../shared/errors";

const amount = z.number().min(1000).max(10_000_000_000).nullable();

/** A lender's VAT finance as a person writes it. An empty term is one the lender has not told. */
export const vatTermsSchema = z
  .object({
    name: z.string().max(320).transform((value) => value.replace(/\s+/g, " ").trim()).pipe(z.string().min(2).max(80)),
    minAmount: amount,
    maxAmount: amount,
    maxTenor: z.number().int().min(1).max(420).nullable(),
    rateFrom: z.number().min(0).max(60).nullable(),
    salesShare: z.number().min(1).max(200).nullable(),
    minMonths: z.number().int().min(0).max(720).nullable(),
    sourceUrl: z
      .string()
      .max(500)
      .transform((value) => value.trim() || null)
      .pipe(z.url({ protocol: /^https?$/ }).nullable()),
  })
  .refine((terms) => terms.minAmount == null || terms.maxAmount == null || terms.minAmount <= terms.maxAmount);

export interface VatProduct extends VatTerms {
  lenderId: number;
}

/** Every VAT finance that runs, of a lender the office deals with. */
export async function listVatProducts(db: Tx): Promise<VatProduct[]> {
  const rows = await db
    .select({ product: vatProducts, lender: lenders })
    .from(vatProducts)
    .innerJoin(lenders, eq(lenders.id, vatProducts.lenderId))
    .where(and(eq(vatProducts.active, true), eq(lenders.active, true)))
    .orderBy(asc(lenders.id));
  return rows.map(({ product, lender }) => ({
    id: String(product.id),
    lenderId: lender.id,
    lenderName: lender.name,
    name: product.name,
    minAmount: product.minAmount,
    maxAmount: product.maxAmount,
    maxTenor: product.maxTenor,
    rateFrom: product.rateFrom,
    salesShare: product.salesShare,
    minMonths: product.minMonths,
    sourceUrl: product.sourceUrl,
    checkedOn: product.checkedOn,
  }));
}

/** Writes what a lender said about its VAT finance. A lender has one, so writing it again corrects it. */
export async function saveVatTerms(db: Db, args: { lenderId: number; input: unknown; actor: Actor; now?: Date }): Promise<void> {
  const parsed = vatTermsSchema.safeParse(args.input);
  if (!parsed.success) throw new DomainError("INVALID_INPUT", parsed.error.issues.map((issue) => issue.path.join(".")).join("; "));
  await db.transaction(async (tx) => {
    const [lender] = await tx.select().from(lenders).where(and(eq(lenders.id, args.lenderId), eq(lenders.active, true)));
    if (!lender) throw new DomainError("NOT_FOUND", `lender ${args.lenderId}`);
    const values = { ...parsed.data, checkedOn: dayOf(args.now ?? new Date()), active: true };
    const [saved] = await tx
      .insert(vatProducts)
      .values({ lenderId: lender.id, ...values })
      .onConflictDoUpdate({ target: vatProducts.lenderId, set: values })
      .returning({ id: vatProducts.id });
    await audit(tx, args.actor, "lender.vat_save", "vat_product", saved!.id, { lender: lender.name, ...parsed.data });
  });
}
