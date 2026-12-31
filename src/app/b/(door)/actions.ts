"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { BROKER_HOME } from "@/domain/brokers";
import { requestOrigin } from "@/server/auth/request";
import { acceptInvite, signInBroker } from "@/server/brokers/access";
import { keepBrokerSession } from "@/server/brokers/gate";
import { dataMode, getDb } from "@/server/db/client";

/** What a form at the brokers' door is told after a try: why it was refused. */
export type DoorAnswer = { error?: string } | undefined;

const text = (max: number) => z.string().max(max);
const enterForm = z.object({ phone: text(40), password: text(200) });
const chooseForm = z.object({ token: text(100), password: text(200) });

const field = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
};

/** A build without a database has no accounts: the door opens on its made-up broker, whatever is typed. */
function demoEnters(): void {
  if (dataMode() === "demo") redirect(BROKER_HOME);
}

/** A broker signs in with their mobile and password. */
export async function enter(_: DoorAnswer, form: FormData): Promise<DoorAnswer> {
  demoEnters();
  const parsed = enterForm.safeParse({ phone: field(form, "phone"), password: field(form, "password") });
  if (!parsed.success) return { error: "BAD_CREDENTIALS" };
  const result = await signInBroker(await getDb(), { ...parsed.data, origin: await requestOrigin() });
  if (result.status === "refused") return { error: result.refusal };
  await keepBrokerSession(result.session);
  redirect(BROKER_HOME);
}

/** A broker chooses their password from their invitation, which signs them in and uses the invitation up. */
export async function choosePassword(token: string, _: DoorAnswer, form: FormData): Promise<DoorAnswer> {
  demoEnters();
  const parsed = chooseForm.safeParse({ token, password: field(form, "password") });
  if (!parsed.success) return { error: "INVITE_CLOSED" };
  const result = await acceptInvite(await getDb(), { ...parsed.data, origin: await requestOrigin() });
  if (result.status === "refused") return { error: result.refusal };
  await keepBrokerSession(result.session);
  redirect(BROKER_HOME);
}
