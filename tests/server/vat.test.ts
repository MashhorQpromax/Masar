import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { readFileSync } from "node:fs";
import type { Connection } from "@/server/db/client";
import { auditLog, vatProducts } from "@/server/db/schema";
import { sql } from "drizzle-orm";
import { seedCatalogue } from "@/server/lenders/service";
import { listVatProducts, saveVatTerms } from "@/server/vat/service";
import { testDb } from "../helpers/db";

let c: Connection;
const actor = { userId: null, role: "admin" } as never;
const said = { name: "تمويل", minAmount: 100_000, maxAmount: 2_000_000, maxTenor: 36, rateFrom: 8, salesShare: 40, minMonths: 24, sourceUrl: "" };

beforeAll(async () => {
  c = await testDb();
  await seedCatalogue(c.db);
});
afterAll(() => c.close());

describe("VAT finance in the catalogue", () => {
  it("starts with what two lenders publish, and leaves unpublished terms empty", async () => {
    const products = await listVatProducts(c.db);
    expect(products.map((p) => [p.lenderName, p.minAmount, p.maxAmount, p.maxTenor, p.rateFrom, p.salesShare])).toEqual([
      ["مصرف الراجحي", 250_000, 5_000_000, 60, 9.5, null],
      ["إمكان للتمويل", null, 5_000_000, null, null, null],
    ]);
  });

  it("gives a database that already has lenders the same two", async () => {
    const before = await listVatProducts(c.db);
    await c.db.delete(vatProducts);
    const inserts = readFileSync("db/migrations/0016_vat_finance.sql", "utf8").split("--> statement-breakpoint").filter((part) => part.includes("INSERT INTO"));
    expect(inserts).toHaveLength(2);
    for (const insert of inserts) await c.db.execute(sql.raw(insert));
    const after = await listVatProducts(c.db);
    expect(after.map(({ id: _, ...rest }) => rest)).toEqual(before.map(({ id: _, ...rest }) => rest));
  });

  it("corrects a lender's terms in place, stamps the day and records it", async () => {
    const [first] = await listVatProducts(c.db);
    await saveVatTerms(c.db, { lenderId: first!.lenderId, input: said, actor, now: new Date("2027-01-05T10:00:00Z") });
    const products = await listVatProducts(c.db);
    expect(products).toHaveLength(2);
    expect(products[0]).toMatchObject({ salesShare: 40, minMonths: 24, sourceUrl: null, checkedOn: "2027-01-05" });
    expect(await c.db.select().from(auditLog).where(eq(auditLog.action, "lender.vat_save"))).toHaveLength(1);
  });

  it("refuses a least amount over the most, a link that is not one, and an unknown lender", async () => {
    const lenderId = (await listVatProducts(c.db))[0]!.lenderId;
    await expect(saveVatTerms(c.db, { lenderId, input: { ...said, minAmount: 3_000_000 }, actor })).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(saveVatTerms(c.db, { lenderId, input: { ...said, sourceUrl: "javascript:alert(1)" }, actor })).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(saveVatTerms(c.db, { lenderId: 9999, input: said, actor })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
