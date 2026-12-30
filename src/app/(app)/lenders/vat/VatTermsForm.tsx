"use client";

import { useState, useTransition } from "react";
import { lenderError } from "@/copy/lenders";
import type { VatProduct } from "@/server/vat/service";
import { NumberField, SelectField, TextField } from "@/ui/fields";
import { CheckIcon } from "@/ui/icons";
import { saveVat } from "./actions";

type Terms = Pick<VatProduct, "name" | "minAmount" | "maxAmount" | "maxTenor" | "rateFrom" | "salesShare" | "minMonths"> & { sourceUrl: string };

const termsOf = (product: VatProduct | undefined): Terms => ({
  name: product?.name ?? "تمويل ضريبة القيمة المضافة",
  minAmount: product?.minAmount ?? null,
  maxAmount: product?.maxAmount ?? null,
  maxTenor: product?.maxTenor ?? null,
  rateFrom: product?.rateFrom ?? null,
  salesShare: product?.salesShare ?? null,
  minMonths: product?.minMonths ?? null,
  sourceUrl: product?.sourceUrl ?? "",
});

/** What a lender told the office about its VAT finance. What it did not say is left empty. */
export function VatTermsForm({ lenders, products }: { lenders: { id: number; name: string }[]; products: VatProduct[] }) {
  const first = products[0]?.lenderId ?? lenders[0]!.id;
  const [lenderId, setLender] = useState(first);
  const [terms, setTerms] = useState<Terms>(() => termsOf(products.find((product) => product.lenderId === first)));
  const [answer, setAnswer] = useState<{ error?: string; saved?: boolean }>({});
  const [busy, run] = useTransition();
  const set =
    <K extends keyof Terms>(key: K) =>
    (value: Terms[K]) => {
      setTerms((before) => ({ ...before, [key]: value }));
      setAnswer({});
    };

  return (
    <details className="tile more vat-edit">
      <summary>سجّل ما قالته الجهة</summary>
      <form
        className="form-more"
        onSubmit={(event) => {
          event.preventDefault();
          run(async () => setAnswer(await saveVat(lenderId, terms)));
        }}
      >
        <div className="fields">
          <SelectField
            label="الجهة"
            value={String(lenderId)}
            options={Object.fromEntries(lenders.map((lender) => [String(lender.id), lender.name]))}
            onChange={(value) => {
              setLender(Number(value));
              setTerms(termsOf(products.find((product) => product.lenderId === Number(value))));
              setAnswer({});
            }}
          />
          <TextField label="اسم المنتج" value={terms.name} onChange={set("name")} maxLength={80} />
          <NumberField label="أدنى مبلغ" money value={terms.minAmount} onChange={set("minAmount")} />
          <NumberField label="أقصى مبلغ" money value={terms.maxAmount} onChange={set("maxAmount")} />
          <NumberField label="أقصى مدة" suffix="شهراً" max={420} value={terms.maxTenor} onChange={set("maxTenor")} />
          <NumberField label="الهامش يبدأ من" suffix="%" decimals={2} max={60} value={terms.rateFrom} onChange={set("rateFrom")} />
          <NumberField label="كم تموّل من المبيعات" suffix="%" decimals={1} max={200} value={terms.salesShare} onChange={set("salesShare")} />
          <NumberField label="أقل عمر للنشاط" suffix="شهراً" max={720} value={terms.minMonths} onChange={set("minMonths")} />
          <TextField label="رابط المصدر" typed="url" value={terms.sourceUrl} onChange={set("sourceUrl")} maxLength={500} />
        </div>
        <div>
          <button type="submit" className="btn btn--navy" disabled={busy} aria-busy={busy}>
            احفظ
          </button>
        </div>
        {answer.error ? (
          <p role="alert" className="said" data-bad>
            {lenderError(answer.error)}
          </p>
        ) : (
          answer.saved && (
            <p role="status" className="said">
              <CheckIcon size={16} />
              حُفظت الشروط.
            </p>
          )
        )}
      </form>
    </details>
  );
}
