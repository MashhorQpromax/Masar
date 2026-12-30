import type { Metadata } from "next";
import { can } from "@/domain/auth";
import { requireActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { listLenders } from "@/server/knowledge/service";
import { listVatProducts } from "@/server/vat/service";
import { LendersNav } from "../LendersNav";
import { VatStudyView } from "./VatStudyView";
import { VatTermsForm } from "./VatTermsForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "تمويل ضريبة القيمة المضافة · مسار" };

/** A first study of a business that asks for finance on its VAT returns. Nothing typed is sent or kept. */
export default async function VatPage() {
  const me = await requireActor();
  const db = await getDb();
  const [products, lenders] = await Promise.all([listVatProducts(db), listLenders(db)]);

  return (
    <>
      <div className="head">
        <div>
          <h1 className="title">تمويل ضريبة القيمة المضافة</h1>
        </div>
        <div className="head-side">
          <p className="where">
            للمنشآت، على إقراراتها الضريبية · <b>لا يُحفظ ما تكتبه</b>
          </p>
        </div>
      </div>
      <LendersNav current="/lenders/vat" />
      <VatStudyView products={products} />
      {can(me.role, "lender.manage") && lenders.length > 0 && (
        <VatTermsForm lenders={lenders.map(({ id, name }) => ({ id, name }))} products={products} />
      )}
    </>
  );
}
