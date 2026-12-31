"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { rowId } from "@/domain/shared/ids";
import { requireInApp } from "@/server/auth/actor";
import { createBroker, inviteBroker, tieLooseFiles, updateBroker } from "@/server/brokers/service";
import { getDb } from "@/server/db/client";
import { linkSecret } from "@/server/messages/request";
import { DomainError } from "@/server/shared/errors";

/** What a form of the brokers' screen is told after it was sent. */
export interface BrokersAnswer {
  done?: boolean;
  error?: string;
}

const field = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
};

async function attempt(run: () => Promise<void>): Promise<BrokersAnswer> {
  try {
    await run();
    return { done: true };
  } catch (error) {
    if (error instanceof DomainError) return { error: error.code };
    throw error;
  }
}

function refresh(): void {
  revalidatePath("/app/brokers");
  revalidatePath("/app");
}

/** A broker's number as a form hands it back. */
const idOf = (value: unknown): number | null => (typeof value === "number" ? rowId(value) : null);

/** Adds a broker with an invitation waiting, then shows it ready to be sent to them. */
export async function addBroker(_before: BrokersAnswer, form: FormData): Promise<BrokersAnswer> {
  const actor = await requireInApp("broker.manage");
  const made: { id: number | null } = { id: null };
  const answer = await attempt(async () => {
    const { id } = await createBroker(await getDb(), { name: field(form, "name"), phone: field(form, "phone"), actor, secret: linkSecret() });
    made.id = id;
    refresh();
  });
  if (answer.done && made.id != null) redirect(`/app/brokers?open=${made.id}&saved=added`);
  return answer;
}

/** Changes a broker's name or mobile. A new mobile starts them over from a fresh invitation. */
export async function editBroker(brokerId: number, _before: BrokersAnswer, form: FormData): Promise<BrokersAnswer> {
  const actor = await requireInApp("broker.manage");
  const id = idOf(brokerId);
  if (id == null) return { error: "NOT_FOUND" };
  return attempt(async () => {
    await updateBroker(await getDb(), { brokerId: id, change: { name: field(form, "name"), phone: field(form, "phone") }, actor, secret: linkSecret() });
    refresh();
  });
}

/** Stops a broker, which signs them out everywhere at once, or lets them in again with the password they had. */
export async function switchBroker(brokerId: number, active: boolean): Promise<BrokersAnswer> {
  const actor = await requireInApp("broker.manage");
  const id = idOf(brokerId);
  if (id == null) return { error: "NOT_FOUND" };
  return attempt(async () => {
    await updateBroker(await getDb(), { brokerId: id, change: { active: active === true }, actor, secret: linkSecret() });
    refresh();
  });
}

/** Makes a broker a new invitation. A password they had stops with it, and their devices are signed out. */
export async function inviteAgain(brokerId: number): Promise<BrokersAnswer> {
  const actor = await requireInApp("broker.manage");
  const id = idOf(brokerId);
  if (id == null) return { error: "NOT_FOUND" };
  return attempt(async () => {
    await inviteBroker(await getDb(), { brokerId: id, actor, secret: linkSecret() });
    refresh();
  });
}

/** Ties to a broker the requests written under their name before they had an account. */
export async function tieLoose(brokerId: number): Promise<BrokersAnswer> {
  const actor = await requireInApp("broker.manage");
  const id = idOf(brokerId);
  if (id == null) return { error: "NOT_FOUND" };
  return attempt(async () => {
    await tieLooseFiles(await getDb(), { brokerId: id, actor });
    refresh();
  });
}
