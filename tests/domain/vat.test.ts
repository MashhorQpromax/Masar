import { describe, expect, it } from "vitest";
import { VAT_CONCERN, vatFindingText, vatTermLines } from "@/copy/vat";
import { studyVat, type VatFacts, type VatTerms } from "@/domain/vat";

const facts = (over: Partial<VatFacts> = {}): VatFacts => ({ declaredSales: 4_000_000, requested: 1_000_000, tenor: 60, monthsRunning: 36, tax: "clear", inDefault: false, ...over });
const terms = (over: Partial<VatTerms> = {}): VatTerms => ({ id: "1", lenderName: "أ", name: "ب", minAmount: 250_000, maxAmount: 5_000_000, maxTenor: 60, rateFrom: 9.5, salesShare: null, minMonths: null, sourceUrl: null, checkedOn: null, ...over });
const one = (f: VatFacts, t: VatTerms) => studyVat(f, [t]).offers[0]!;
const codes = (f: VatFacts, t: VatTerms) => one(f, t).findings.map((finding) => finding.code);

describe("VAT finance", () => {
  it("asks about what a lender does not publish and never approves", () => {
    const offer = one(facts(), terms());
    expect(offer.verdict).toBe("ask");
    expect(offer.findings.map((f) => f.code)).toEqual(["SHARE_UNKNOWN", "REQUIRED_AGE_UNKNOWN"]);
    expect(one(facts(), terms({ salesShare: 45, minMonths: 12 }))).toMatchObject({ verdict: "ask", findings: [], amount: 1_000_000 });
  });

  it("gives the least installment, on a reducing balance", () => {
    // 1,000,000 over 60 months at 9.5% a year reducing.
    expect(one(facts(), terms()).installmentFrom).toBe(21_002);
    expect(one(facts(), terms({ rateFrom: null })).installmentFrom).toBeNull();
    expect(one(facts({ tenor: null }), terms({ maxTenor: null })).installmentFrom).toBeNull();
  });

  it("holds the amount to the lender's ceiling and to its share of the sales", () => {
    expect(one(facts({ requested: 9_000_000 }), terms())).toMatchObject({ amount: 5_000_000 });
    expect(one(facts({ requested: 3_000_000 }), terms({ salesShare: 45 }))).toMatchObject({ amount: 1_800_000 });
    expect(codes(facts({ requested: 3_000_000 }), terms({ salesShare: 45 }))).toContain("CAPPED");
  });

  it("refuses under the least amount, whether asked for or left by the sales", () => {
    expect(one(facts({ requested: 200_000 }), terms())).toMatchObject({ verdict: "refused", amount: null, installmentFrom: null });
    expect(codes(facts({ declaredSales: 400_000, requested: 300_000 }), terms({ salesShare: 45 }))).toContain("UNDER_LEAST");
    expect(one(facts({ requested: 250_000 }), terms()).verdict).toBe("ask");
  });

  it("refuses a business with no sales or too new, and asks when it does not know", () => {
    expect(codes(facts({ declaredSales: 0 }), terms())).toContain("NO_SALES");
    expect(codes(facts({ declaredSales: null }), terms())).toContain("SALES_MISSING");
    expect(codes(facts({ monthsRunning: 6 }), terms({ minMonths: 12 }))).toContain("TOO_NEW");
    expect(codes(facts({ monthsRunning: null }), terms({ minMonths: 12 }))).toContain("AGE_UNKNOWN");
    expect(codes(facts({ monthsRunning: null }), terms({ minMonths: 0 }))).toEqual(["SHARE_UNKNOWN"]);
  });

  it("lists lenders to ask before those that do not fit", () => {
    const { offers } = studyVat(facts({ requested: 100_000 }), [terms({ id: "1" }), terms({ id: "2", minAmount: null })]);
    expect(offers.map((offer) => offer.terms.id)).toEqual(["2", "1"]);
  });

  it("says every concern and finding in words", () => {
    const { concerns } = studyVat(facts({ declaredSales: 100_000, tax: "owing", inDefault: true }), []);
    expect(concerns).toEqual(["UNDER_REGISTRATION", "TAX_OWING", "IN_DEFAULT"]);
    for (const concern of concerns) expect(VAT_CONCERN[concern]).toBeTruthy();
    for (const f of [facts({ declaredSales: 0, requested: 1000, monthsRunning: 1 }), facts({ declaredSales: null, monthsRunning: null, requested: 9_000_000 })])
      for (const finding of one(f, terms({ minMonths: 12 })).findings) expect(vatFindingText(finding)).toMatch(/[\u0600-\u06ff]/);
    expect(vatTermLines(terms({ maxTenor: null }))[2]!.value).toBe("لم تُعلنه");
  });
});
