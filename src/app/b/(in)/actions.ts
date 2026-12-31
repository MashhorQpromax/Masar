"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { latinDigits } from "@/copy/format";
import { BROKER_HOME, BROKER_LOGIN, brokerRequestPath } from "@/domain/brokers";
import { FILE_MAX_BYTES } from "@/domain/documents";
import { isFollowKind } from "@/domain/follow";
import { rowId } from "@/domain/shared/ids";
import { requestOrigin } from "@/server/auth/request";
import { changeBrokerPassword, signOutBroker } from "@/server/brokers/access";
import { brokerSessionToken, dropBrokerSession, requireBroker } from "@/server/brokers/gate";
import { brokerFile, brokerSay, brokerSubmit, type BrokerSelf } from "@/server/brokers/portal";
import { dataMode, getDb, type Db } from "@/server/db/client";
import { DomainError } from "@/server/shared/errors";

/** What a form of a broker's page is told after it was sent. */
export interface BrokerAnswer {
  done?: boolean;
  error?: string;
}

const field = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
};

/**
 * Runs one thing a broker sends. Who they are is asked again on every send, so a broker who was
 * stopped a moment ago, or whose session ran out, sends nothing and is taken to the door. The
 * services then keep the broker to their own requests.
 */
async function asBroker(run: (db: Db, broker: BrokerSelf, ip: string | null) => Promise<void>): Promise<BrokerAnswer> {
  const broker = await requireBroker();
  const db = await getDb();
  const { ip } = await requestOrigin();
  try {
    await run(db, broker, ip);
    return { done: true };
  } catch (error) {
    if (error instanceof DomainError) return { error: error.code };
    throw error;
  }
}

/** A request's number as a form hands it back. */
const idOf = (value: unknown): number | null => (typeof value === "number" ? rowId(value) : null);

/** An amount as typed: digits in either script, with or without separators. Null when nothing was typed. */
function amountOf(text: string): number | null {
  const digits = latinDigits(text).replace(/[^0-9]/g, "");
  return digits ? Number(digits) : null;
}

/** A request the broker sends in. It opens on its own page, where papers can follow it. */
export async function submitRequest(_before: BrokerAnswer, form: FormData): Promise<BrokerAnswer> {
  const kind = field(form, "kind");
  const opened: { id: number | null } = { id: null };
  const answer = await asBroker(async (db, broker, ip) => {
    const { clientId } = await brokerSubmit(db, {
      broker,
      input: { name: field(form, "name"), phone: field(form, "phone"), city: field(form, "city"), kind: isFollowKind(kind) ? kind : null, amount: amountOf(field(form, "amount")), said: field(form, "said") },
      ip,
    });
    opened.id = clientId;
    revalidatePath(BROKER_HOME);
  });
  if (answer.done && opened.id != null) redirect(`${brokerRequestPath(opened.id)}?saved=new`);
  return answer;
}

/** A word from the broker to the office on one of their requests. */
export async function sayToOffice(clientId: number, _before: BrokerAnswer, form: FormData): Promise<BrokerAnswer> {
  const id = idOf(clientId);
  if (id == null) return { error: "NOT_FOUND" };
  return asBroker(async (db, broker, ip) => {
    await brokerSay(db, { broker, clientId: id, text: field(form, "said"), ip });
    revalidatePath(brokerRequestPath(id));
  });
}

/** Keeps one file the broker sends for one of their requests. */
export async function sendFile(clientId: number, formData: FormData): Promise<{ error?: string }> {
  // Who is sending is asked before anything else, also where nothing will be kept.
  await requireBroker();
  // The demo holds invented requests and is open to anyone with its address. A real paper is never taken there.
  if (dataMode() === "demo") return { error: "DEMO" };
  const id = idOf(clientId);
  const file = formData.get("file");
  if (id == null) return { error: "NOT_FOUND" };
  if (!(file instanceof File) || file.size === 0) return { error: "NO_FILE" };
  if (file.size > FILE_MAX_BYTES) return { error: "FILE_TOO_LARGE" };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const answer = await asBroker(async (db, broker, ip) => {
    await brokerFile(db, { broker, clientId: id, file: { name: file.name, bytes }, ip });
    revalidatePath(brokerRequestPath(id));
  });
  return answer.error ? { error: answer.error } : {};
}

const passwords = z.object({ current: z.string().max(200), next: z.string().max(200) });

/** A broker changes their own password. The one they have is asked first; their other devices are signed out. */
export async function changePassword(_before: BrokerAnswer, form: FormData): Promise<BrokerAnswer> {
  const broker = await requireBroker();
  // A build without a database has no accounts, so there is no password there to change.
  if (dataMode() === "demo") return { error: "DEMO" };
  const parsed = passwords.safeParse({ current: field(form, "current"), next: field(form, "next") });
  if (!parsed.success) return { error: "WRONG_PASSWORD" };
  try {
    await changeBrokerPassword(await getDb(), { broker, ...parsed.data, sessionToken: await brokerSessionToken(), origin: await requestOrigin() });
    return { done: true };
  } catch (error) {
    if (error instanceof DomainError) return { error: error.code };
    throw error;
  }
}

/** Signs the broker out of this device, and takes them to the door. */
export async function leave(): Promise<void> {
  await requireBroker();
  if (dataMode() !== "demo") {
    await signOutBroker(await getDb(), { token: await brokerSessionToken(), origin: await requestOrigin() });
    await dropBrokerSession();
  }
  redirect(BROKER_LOGIN);
}
