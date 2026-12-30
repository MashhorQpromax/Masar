/**
 * VAT finance: money a lender gives a business on the strength of the VAT returns it filed.
 *
 * It is studied apart from the products a person is matched to. Those are measured against a salary
 * and SAMA's deduction rules for individuals; this one is measured against the sales a business
 * declared. What a lender does not publish is null here, and null is a question to ask the lender,
 * never a number to assume.
 */
import { installmentFor } from "../finance";

/** Papers named by the lenders that publish a list, and the returns the finance rests on. */
export const VAT_PAPERS = ["application", "owner_id", "cr", "vat_certificate", "vat_returns", "licence", "address", "articles"] as const;
export type VatPaper = (typeof VAT_PAPERS)[number];

/** Sales a year under which a business may not register for VAT, so it has no returns to finance. */
export const VAT_REGISTRATION_FLOOR = 187_500;

export interface VatTerms {
  id: string;
  lenderName: string;
  name: string;
  minAmount: number | null;
  maxAmount: number | null;
  maxTenor: number | null;
  /** The lowest margin the lender announces, percent a year. */
  rateFrom: number | null;
  /** The most it lends as a percent of the last twelve months of declared sales. */
  salesShare: number | null;
  /** Months the business must have been running. */
  minMonths: number | null;
  sourceUrl: string | null;
  /** The day the source was read, as a day in Riyadh. */
  checkedOn: string | null;
}

export type TaxStanding = "clear" | "owing" | "unknown";

export interface VatFacts {
  /** Sales declared in the VAT returns of the last twelve months, before the tax. */
  declaredSales: number | null;
  requested: number | null;
  tenor: number | null;
  monthsRunning: number | null;
  /** Whether every return is filed and paid. */
  tax: TaxStanding;
  inDefault: boolean;
}

/** `block` refuses, `ask` needs an answer first. */
export type VatFinding =
  | { level: "block"; code: "NO_SALES" }
  | { level: "block"; code: "UNDER_LEAST"; least: number }
  | { level: "block"; code: "TOO_NEW"; months: number }
  | { level: "ask"; code: "SALES_MISSING" }
  | { level: "ask"; code: "SHARE_UNKNOWN" }
  | { level: "ask"; code: "AGE_UNKNOWN"; months: number }
  | { level: "ask"; code: "REQUIRED_AGE_UNKNOWN" }
  | { level: "ask"; code: "CAPPED"; most: number };

export type VatConcern = "UNDER_REGISTRATION" | "TAX_OWING" | "TAX_UNKNOWN" | "IN_DEFAULT";

export interface VatOffer {
  terms: VatTerms;
  verdict: "refused" | "ask";
  findings: VatFinding[];
  /** The amount asked for, held to every limit that is known. Null when nothing is asked or it is refused. */
  amount: number | null;
  tenor: number | null;
  /** The least the installment can be: the announced margin is a starting one, on a reducing balance. */
  installmentFrom: number | null;
}

export interface VatStudy {
  offers: VatOffer[];
  concerns: VatConcern[];
}

function offerOf(facts: VatFacts, terms: VatTerms): VatOffer {
  const findings: VatFinding[] = [];
  const { declaredSales: sales, requested } = facts;

  if (sales === 0) findings.push({ level: "block", code: "NO_SALES" });
  if (sales == null) findings.push({ level: "ask", code: "SALES_MISSING" });
  if (terms.salesShare == null) findings.push({ level: "ask", code: "SHARE_UNKNOWN" });

  const bySales = sales != null && terms.salesShare != null ? Math.floor((sales * terms.salesShare) / 100) : null;
  const limits = [terms.maxAmount, bySales].filter((limit): limit is number => limit != null);
  const most = limits.length ? Math.min(...limits) : null;

  if (terms.minAmount != null) {
    const reach = Math.min(requested || Infinity, most ?? Infinity);
    if (reach < terms.minAmount) findings.push({ level: "block", code: "UNDER_LEAST", least: terms.minAmount });
  }
  if (requested && most != null && requested > most) findings.push({ level: "ask", code: "CAPPED", most });

  if (terms.minMonths == null) findings.push({ level: "ask", code: "REQUIRED_AGE_UNKNOWN" });
  else if (terms.minMonths > 0) {
    if (facts.monthsRunning == null) findings.push({ level: "ask", code: "AGE_UNKNOWN", months: terms.minMonths });
    else if (facts.monthsRunning < terms.minMonths) findings.push({ level: "block", code: "TOO_NEW", months: terms.minMonths });
  }

  const refused = findings.some((finding) => finding.level === "block");
  const amount = refused || !requested ? null : Math.min(requested, most ?? Infinity);
  const tenor = terms.maxTenor == null ? facts.tenor || null : Math.min(facts.tenor || terms.maxTenor, terms.maxTenor);
  const installmentFrom = amount && tenor && terms.rateFrom != null ? Math.round(installmentFor(amount, tenor, terms.rateFrom, "reducing")) : null;
  // Even a lender with nothing left to ask decides for itself: no answer here is an approval.
  return { terms, verdict: refused ? "refused" : "ask", findings, amount, tenor, installmentFrom };
}

/** Holds a business against every lender's VAT finance. Lenders that may take it come first, the larger amount first. */
export function studyVat(facts: VatFacts, products: readonly VatTerms[]): VatStudy {
  const concerns: VatConcern[] = [];
  if (facts.declaredSales != null && facts.declaredSales > 0 && facts.declaredSales < VAT_REGISTRATION_FLOOR) concerns.push("UNDER_REGISTRATION");
  if (facts.tax === "owing") concerns.push("TAX_OWING");
  if (facts.tax === "unknown") concerns.push("TAX_UNKNOWN");
  if (facts.inDefault) concerns.push("IN_DEFAULT");
  const offers = products.map((terms) => offerOf(facts, terms));
  offers.sort((a, b) => Number(a.verdict === "refused") - Number(b.verdict === "refused") || (b.amount ?? 0) - (a.amount ?? 0));
  return { offers, concerns };
}
